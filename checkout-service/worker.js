/*
  Fiori checkout service (Cloudflare Worker)
  - POST /checkout  : checks the cups, works out the total itself, and asks Yoco for a secure payment page
  - POST /eft       : checks the cups, gives the order a number and returns our banking details (set in Cloudflare)
  - GET  /status    : asks Yoco whether a payment went through, so the website can show "paid"
  - GET  /          : a simple health check (shows test or live mode, never the key)
  The Yoco secret key lives only in Cloudflare, as the secret YOCO_SECRET_KEY. It is never in this file.
  Delivery is a flat fee by zone (straight-line distance from our Bergvliet kitchen to the pin of the chosen address).
  Fiori books the Uber Courier itself. The fee is worked out here, never trusted from the browser, and the website uses the same zones.
  Beyond the last zone we don't deliver: the order is refused here and the website offers collection or WhatsApp instead.
  Flavours come from the website, so new flavours need no change here. The price is worked out here from the number of cups.
*/

const PRICE_CENTS = 5000;          // R50 per 120 ml cup (can be changed in Cloudflare with a PRICE_CENTS variable)
const MIN_CUPS = 4;
const MAX_EACH = 10;               // more than 10 of one flavour goes to WhatsApp
const LIVE_ORIGINS = ["https://fiori-gelato.co.za", "https://www.fiori-gelato.co.za"];
const YOCO = "https://payments.yoco.com/api/checkouts";
// Our EFT details (shown only to a customer who has confirmed an order). Any of these can be overridden in Cloudflare settings.
const BANK = {bank: "FNB (First National Bank)", accountName: "", accountNumber: "63230700452", branchCode: "250655", accountType: "Cheque / current"};

// Delivery zones: up to this many km in a straight line from the kitchen, this fee in rand. Keep in step with ZONES in the website's app.js.
const KITCHEN = {lat: -34.0486091, lng: 18.4470313};   // 18 Midwood Ave, Bergvliet
const ZONES = [[4, 45], [8, 85], [12, 95], [24, 185], [35, 270]];   // we deliver up to 35 km; further is too far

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

// ---------- Delivery zones ----------
function kmFromKitchen(lat, lng) {
  const r = Math.PI / 180, dLat = (lat - KITCHEN.lat) * r, dLng = (lng - KITCHEN.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(KITCHEN.lat * r) * Math.cos(lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
}
// checkout and EFT: when the customer chose delivery, work out the zone fee here and add it
function deliveryFor(body) {
  const d = body && body.delivery;
  if (!d || typeof d !== "object") return {fee: 0};
  const lat = Number(d.lat), lng = Number(d.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return {fee: 0, unpriced: true};
  const km = kmFromKitchen(lat, lng), i = ZONES.findIndex(([max]) => km <= max);
  if (i < 0) return {fee: 0, unpriced: true, km};
  return {fee: ZONES[i][1] * 100, zone: i + 1, km};
}

async function createCheckout(request, env, h) {
  const r = await readCups(request, env, h); if (r.err) return r.err;
  const {body, cups, lines, price} = r;
  const del = deliveryFor(body);
  if (del.unpriced) return json({error: "This address is too far for our delivery. Choose collection instead, or chat with us on WhatsApp."}, 400, h);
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
      metadata: {orderNo, cups: String(cups), items: lines.join(", ").slice(0, 400), delivery: del.fee ? String(del.fee / 100) : (del.unpriced ? "to confirm" : "collection"), zone: del.zone ? String(del.zone) : ""},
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
  const del = deliveryFor(r.body);
  if (del.unpriced) return json({error: "This address is too far for our delivery. Choose collection instead, or chat with us on WhatsApp."}, 400, h);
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
      return new Response(`Fiori checkout is running (${mode(env)} mode). Delivery: flat fees by zone.`, {headers: {"Content-Type": "text/plain; charset=utf-8"}});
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
