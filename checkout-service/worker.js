/*
  Fiori checkout service (Cloudflare Worker)
  - POST /checkout  : checks the cups, works out the total itself, and asks Yoco for a secure payment page
  - POST /eft       : checks the cups, gives the order a number and returns our banking details (set in Cloudflare)
  - GET  /status    : asks Yoco whether a payment went through, so the website can show "paid"
  - POST /delivery-quote : asks Uber Direct what a courier from our Bergvliet kitchen to the customer's address costs right now
  - GET  /          : a simple health check (shows test or live mode, never the key)
  The Yoco secret key lives only in Cloudflare, as the secret YOCO_SECRET_KEY. It is never in this file.
  Uber Direct uses three Cloudflare secrets: UBER_CUSTOMER_ID, UBER_CLIENT_ID, UBER_CLIENT_SECRET (testing ones first, then production),
  and our collection point in Cloudflare variables: PICKUP_ADDRESS (one line), PICKUP_LAT, PICKUP_LNG, and PICKUP_PHONE.
  Delivery is priced here, never trusted from the browser: checkout and EFT ask Uber again and add that fee to the total.
  Flavours come from the website, so new flavours need no change here. The price is worked out here from the number of cups.
*/

const PRICE_CENTS = 5000;          // R50 per 120 ml cup (can be changed in Cloudflare with a PRICE_CENTS variable)
const MIN_CUPS = 4;
const MAX_EACH = 10;               // more than 10 of one flavour goes to WhatsApp
const LIVE_ORIGINS = ["https://fiori-gelato.co.za", "https://www.fiori-gelato.co.za"];
const YOCO = "https://payments.yoco.com/api/checkouts";
// Our EFT details (shown only to a customer who has confirmed an order). Any of these can be overridden in Cloudflare settings.
const BANK = {bank: "FNB (First National Bank)", accountName: "", accountNumber: "63230700452", branchCode: "250655", accountType: "Cheque / current"};

const UBER_AUTH = "https://auth.uber.com/oauth/v2/token";
const UBER_API = "https://api.uber.com/v1/customers";
const uberReady = (env) => Boolean(env.UBER_CUSTOMER_ID && env.UBER_CLIENT_ID && env.UBER_CLIENT_SECRET && env.PICKUP_ADDRESS);

const mode = (env) => (env.YOCO_SECRET_KEY || "").startsWith("sk_live_") ? "live" : (env.YOCO_SECRET_KEY ? "test" : "no key");

function cors(request, env) {
  const origin = request.headers.get("Origin") || "";
  // live keys only answer the real website; test keys also answer previews while we build
  const ok = LIVE_ORIGINS.includes(origin) || (mode(env) === "test" && origin);
  return ok ? {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  } : {};
}
const json = (data, status, headers) => new Response(JSON.stringify(data), {status, headers: {"Content-Type": "application/json", ...headers}});

function orderNumber() {
  const d = new Date(Date.now() + 2 * 3600 * 1000);   // Cape Town time
  const mmdd = String(d.getUTCMonth() + 1).padStart(2, "0") + String(d.getUTCDate()).padStart(2, "0");
  const n = new Uint32Array(1); crypto.getRandomValues(n);
  return `FIO-${mmdd}-${String(1000 + (n[0] % 9000))}`;
}

async function readCups(request, env, h) {
  let body;
  try { body = await request.json(); } catch (_) { return {err: json({error: "Bad request"}, 400, h)}; }
  const items = body && body.items && typeof body.items === "object" ? body.items : {};
  let cups = 0; const lines = [];
  const price = Number(env.PRICE_CENTS) > 0 ? Number(env.PRICE_CENTS) : PRICE_CENTS;
  if (Object.keys(items).length > 30) return {err: json({error: "Too many flavours"}, 400, h)};
  for (const [raw_name, raw] of Object.entries(items)) {
    const q = Number(raw);
    const name = String(raw_name).replace(/[^\p{L}\p{N} &'’,.()-]/gu, "").trim().slice(0, 60);
    if (!name || !Number.isInteger(q) || q < 0) return {err: json({error: "Unknown flavour or quantity"}, 400, h)};
    if (q > MAX_EACH) return {err: json({error: `More than ${MAX_EACH} of one flavour is a large order. Please WhatsApp us.`}, 400, h)};
    if (q > 0) { cups += q; lines.push(`${q} x ${name}`); }
  }
  if (cups < MIN_CUPS) return {err: json({error: `Please choose at least ${MIN_CUPS} cups.`}, 400, h)};
  return {body, cups, lines, price};
}

// ---------- Uber Direct ----------
let uberToken = null;   // kept while this worker stays warm; Uber's tokens last 30 days
async function uberAuth(env) {
  if (uberToken && uberToken.until > Date.now() + 60000) return uberToken.value;
  const res = await fetch(UBER_AUTH, {method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded"},
    body: new URLSearchParams({client_id: env.UBER_CLIENT_ID, client_secret: env.UBER_CLIENT_SECRET, grant_type: "client_credentials", scope: "eats.deliveries"})});
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.access_token) throw new Error("uber auth");
  uberToken = {value: out.access_token, until: Date.now() + (Number(out.expires_in) || 3600) * 1000};
  return uberToken.value;
}
// Uber wants each address as a small JSON string; Google gives us one line plus the exact spot, which Uber uses first
function uberAddress(line) {
  const parts = String(line || "").split(",").map((s) => s.trim()).filter(Boolean).filter((p) => !/^south africa$/i.test(p));
  const zip = (String(line).match(/\b(\d{4})\b/) || [])[1] || "";
  const street = parts.filter((p) => !/^\d{4}$/.test(p) && !/^cape town$/i.test(p)).slice(0, 2);
  return JSON.stringify({street_address: street.length ? street : [String(line).slice(0, 120)], city: "Cape Town", state: "Western Cape", zip_code: zip, country: "ZA"});
}
function readDrop(d) {
  if (!d || typeof d !== "object") return null;
  const address = String(d.address || "").slice(0, 200).trim(), lat = Number(d.lat), lng = Number(d.lng);
  if (address.length < 6 || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -34.5 || lat > -33.3 || lng < 18.2 || lng > 19.1) return {far: true};   // greater Cape Town only
  return {address, lat, lng};
}
async function uberQuote(env, drop) {
  const token = await uberAuth(env);
  const body = {
    pickup_address: uberAddress(env.PICKUP_ADDRESS), dropoff_address: uberAddress(drop.address),
    dropoff_latitude: drop.lat, dropoff_longitude: drop.lng,
    pickup_phone_number: env.PICKUP_PHONE || "+27615226675",
  };
  if (Number.isFinite(Number(env.PICKUP_LAT)) && Number.isFinite(Number(env.PICKUP_LNG)) && env.PICKUP_LAT) { body.pickup_latitude = Number(env.PICKUP_LAT); body.pickup_longitude = Number(env.PICKUP_LNG); }
  const res = await fetch(`${UBER_API}/${env.UBER_CUSTOMER_ID}/delivery_quotes`, {method: "POST", headers: {"Content-Type": "application/json", "Authorization": `Bearer ${token}`}, body: JSON.stringify(body)});
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !Number.isFinite(Number(out.fee))) throw Object.assign(new Error("uber quote"), {detail: out.code || out.message || res.status});
  const fee = Math.ceil(Number(out.fee) / 100) * 100;   // Uber quotes in cents; we round up to the whole rand
  return {fee, quoteId: out.id, expires: out.expires, etaMinutes: out.duration || null};
}
async function deliveryQuote(request, env, h) {
  if (!uberReady(env)) return json({error: "Delivery pricing is not set up yet. We'll confirm the delivery cost on WhatsApp."}, 503, h);
  let body; try { body = await request.json(); } catch (_) { return json({error: "Bad request"}, 400, h); }
  const drop = readDrop(body);
  if (!drop) return json({error: "Choose your address from the suggestions so we can price the delivery."}, 400, h);
  if (drop.far) return json({error: "We only deliver within Cape Town for now."}, 400, h);
  try { const q = await uberQuote(env, drop); return json({fee: q.fee / 100, quoteId: q.quoteId, expires: q.expires, etaMinutes: q.etaMinutes}, 200, h); }
  catch (e) { return json({error: "We couldn't get an Uber price for this address just now. We'll confirm the delivery cost on WhatsApp.", detail: String(e.detail || "")}, 502, h); }
}
// checkout and EFT: when the customer chose delivery, price it again here and add it
async function deliveryFor(body, env) {
  if (!body || !body.delivery) return {fee: 0};
  const drop = readDrop(body.delivery);
  if (!drop || drop.far || !uberReady(env)) return {fee: 0, unpriced: true};
  try { const q = await uberQuote(env, drop); return {fee: q.fee, quoteId: q.quoteId}; } catch (_) { return {fee: 0, unpriced: true}; }
}

async function createCheckout(request, env, h) {
  const r = await readCups(request, env, h); if (r.err) return r.err;
  const {body, cups, lines, price} = r;
  const del = await deliveryFor(body, env);
  const site = (env.SITE_URL || LIVE_ORIGINS[0]).replace(/\/$/, "");
  const back = String(body.returnTo || "").startsWith("http") && mode(env) === "test" ? String(body.returnTo).split("?")[0] : `${site}/order.html`;
  const orderNo = orderNumber();
  const res = await fetch(YOCO, {
    method: "POST",
    headers: {"Content-Type": "application/json", "Authorization": `Bearer ${env.YOCO_SECRET_KEY}`, "Idempotency-Key": crypto.randomUUID()},
    body: JSON.stringify({
      amount: cups * price + del.fee,
      currency: "ZAR",
      successUrl: `${back}?paid=${orderNo}`,
      cancelUrl: `${back}?cancelled=${orderNo}`,
      failureUrl: `${back}?failed=${orderNo}`,
      metadata: {orderNo, cups: String(cups), items: lines.join(", ").slice(0, 400), delivery: del.fee ? String(del.fee / 100) : (del.unpriced ? "to confirm" : "collection"), uberQuote: del.quoteId || ""},
    }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.redirectUrl) return json({error: "Yoco could not start the payment. Please try again, or WhatsApp us."}, 502, h);
  return json({orderNo, checkoutId: out.id, redirectUrl: out.redirectUrl, total: (cups * price + del.fee) / 100, delivery: del.fee / 100, deliveryUnpriced: Boolean(del.unpriced), mode: mode(env)}, 200, h);
}

// EFT: gives the order a number and hands back our banking details (kept in Cloudflare settings, not on the website)
async function createEft(request, env, h) {
  const bank = {bank: env.BANK_NAME || BANK.bank, accountName: env.BANK_ACCOUNT_NAME || BANK.accountName, accountNumber: env.BANK_ACCOUNT_NUMBER || BANK.accountNumber, branchCode: env.BANK_BRANCH_CODE || BANK.branchCode, accountType: env.BANK_ACCOUNT_TYPE || BANK.accountType};
  if (!bank.bank || !bank.accountNumber || !bank.branchCode) return json({error: "EFT is not set up yet. Please pay by card, or WhatsApp us."}, 503, h);
  const r = await readCups(request, env, h); if (r.err) return r.err;
  const del = await deliveryFor(r.body, env);
  return json({orderNo: orderNumber(), total: (r.cups * r.price + del.fee) / 100, delivery: del.fee / 100, deliveryUnpriced: Boolean(del.unpriced), items: r.lines, bank}, 200, h);
}

async function checkStatus(url, env, h) {
  const id = url.searchParams.get("id") || "";
  if (!/^ch_[A-Za-z0-9]+$/.test(id)) return json({error: "Bad checkout id"}, 400, h);
  const res = await fetch(`${YOCO}/${id}`, {headers: {"Authorization": `Bearer ${env.YOCO_SECRET_KEY}`}});
  const out = await res.json().catch(() => ({}));
  if (!res.ok) return json({error: "Could not check this payment"}, 502, h);
  return json({status: out.status, paid: out.status === "completed", orderNo: out.metadata && out.metadata.orderNo, mode: mode(env)}, 200, h);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), h = cors(request, env);
    if (request.method === "OPTIONS") return new Response(null, {status: 204, headers: h});
    if (url.pathname === "/" && request.method === "GET")
      return new Response(`Fiori checkout is running (${mode(env)} mode). Uber delivery pricing: ${uberReady(env) ? "on" : "not set up"}.`, {headers: {"Content-Type": "text/plain; charset=utf-8"}});
    if (url.pathname === "/delivery-quote" && request.method === "POST") {
      if (!h["Access-Control-Allow-Origin"]) return json({error: "Not allowed"}, 403, h);
      return deliveryQuote(request, env, h);
    }
    if (url.pathname === "/eft" && request.method === "POST") {
      if (!h["Access-Control-Allow-Origin"]) return json({error: "Not allowed"}, 403, h);
      return createEft(request, env, h);
    }
    if (!env.YOCO_SECRET_KEY) return json({error: "Checkout is not set up yet"}, 503, h);
    if (url.pathname === "/checkout" && request.method === "POST") {
      if (!h["Access-Control-Allow-Origin"]) return json({error: "Not allowed"}, 403, h);   // only the Fiori website may start payments
      return createCheckout(request, env, h);
    }
    if (url.pathname === "/status" && request.method === "GET") return checkStatus(url, env, h);
    return json({error: "Not found"}, 404, h);
  },
};
