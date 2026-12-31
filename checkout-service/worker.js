/*
  Fiori checkout service (Cloudflare Worker)
  - POST /checkout  : checks the cups, works out the total itself, and asks Yoco for a secure payment page
  - GET  /status    : asks Yoco whether a payment went through, so the website can show "paid"
  - POST /yoco-webhook : Yoco tells us a payment went through; we check it with Yoco ourselves, then the order email goes out
  - /admin/register-webhook?key=… : one-time setup, registers /yoco-webhook with Yoco (redo after switching to the live key)
  Orders: when someone presses Pay, the full order goes to Fiori's Google Apps Script (ORDERS_URL, with ORDERS_SECRET) and is kept
  in the "Orders" tab as "Awaiting payment". When Yoco confirms the payment, the script marks it paid and emails cpt@fiori-gelato.co.za
  with the order and the one-tap WhatsApp confirmation link. This no longer depends on the customer coming back to the website.
  - POST /voucher   : checks a voucher code (covers 4 cups and the delivery fee); it is only used up when the order goes through
  - GET  /stock     : which flavours are out of stock (names only; the counts stay private in the "Stock" tab of the Responses sheet)
  - GET  /          : a simple health check (shows test or live mode, never the key)
  The Yoco secret key lives only in Cloudflare, as the secret YOCO_SECRET_KEY. It is never in this file.
  - POST /quote     : the delivery fee for a chosen address pin ({fee} in rand, or {far: true}); never says where the kitchen is
  Delivery is a flat fee by zone (straight-line distance from the kitchen to the pin of the chosen address). The kitchen's location
  is a Cloudflare secret, KITCHEN ("lat,lng"), and is never written in this file or on the website: the address must stay private.
  Fiori books the Uber Courier itself. The fee is worked out here, never trusted from the browser; the website asks /quote.
  Beyond the last zone we don't deliver: the order is refused here and the website offers WhatsApp instead.
  Collection is switched off during the free-delivery promotion (COLLECTION below), so every order must have a delivery address.
  Flavours come from the website, so new flavours need no change here. The price is worked out here from the number of cups.
*/

const PRICE_CENTS = 5000;          // R50 per 120 ml cup (can be changed in Cloudflare with a PRICE_CENTS variable)
const MIN_CUPS = 4;
const MAX_EACH = 10;               // more than 10 of one flavour goes to WhatsApp
const LIVE_ORIGINS = ["https://fiori-gelato.co.za", "https://www.fiori-gelato.co.za"];
const YOCO = "https://payments.yoco.com/api/checkouts";
// Card payments only (Yoco). EFT was removed on 10 Dec 2026.

// Delivery zones: up to this many km in a straight line from the kitchen, this fee in rand.
// Promotion (from 21 Dec 2026): free within 15 km, a flat R50 from 15 to 25 km; further is too far.
// Before the promotion it was [[4, 45], [8, 85], [12, 95], [25, 185]].
const ZONES = [[15, 0], [25, 50]];
const COLLECTION = false;   // collection is off during the promotion; set to true to allow orders without delivery again
const kitchen = (env) => { const [lat, lng] = String(env.KITCHEN || "").split(",").map(Number); return Number.isFinite(lat) && Number.isFinite(lng) ? {lat, lng} : null; };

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
function kmFrom(k, lat, lng) {
  const r = Math.PI / 180, dLat = (lat - k.lat) * r, dLng = (lng - k.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(k.lat * r) * Math.cos(lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
}
// the zone fee for a pin: {fee (cents), zone} | {far} | {noKitchen}; the distance itself never leaves this service
function zoneFor(env, lat, lng) {
  const k = kitchen(env); if (!k) return {noKitchen: true};
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return {far: true};
  const i = ZONES.findIndex(([max]) => kmFrom(k, lat, lng) <= max);
  return i < 0 ? {far: true} : {fee: ZONES[i][1] * 100, zone: i + 1};
}
// checkout: work out the delivery fee here and add it (no delivery = collection, only when COLLECTION is on)
function deliveryFor(env, body) {
  const d = body && body.delivery;
  if (!d || typeof d !== "object") return COLLECTION ? {fee: 0, collection: true} : {missing: true};
  const z = zoneFor(env, Number(d.lat), Number(d.lng));
  if (z.noKitchen) return {broken: true};
  if (z.far) return {unpriced: true};
  return {fee: z.fee, zone: z.zone, delivered: true};
}
const delLabel = (del) => del.collection ? "collection" : (del.fee ? String(del.fee / 100) : "free");
async function quote(request, env, h) {
  let b; try { b = await request.json(); } catch (_) { return json({error: "Bad request"}, 400, h); }
  const z = zoneFor(env, Number(b && b.lat), Number(b && b.lng));
  if (z.noKitchen) return json({error: "Delivery can’t be worked out just now."}, 503, h);
  return json(z.far ? {far: true} : {fee: z.fee / 100}, 200, h);
}

// ---------- Order emails (through Fiori's Google Apps Script) ----------
async function notify(env, data) {
  if (!env.ORDERS_URL || !env.ORDERS_SECRET) return false;
  try {
    const res = await fetch(env.ORDERS_URL, {method: "POST", redirect: "follow", headers: {"Content-Type": "application/json"}, body: JSON.stringify({secret: env.ORDERS_SECRET, ...data})});
    return res.ok;
  } catch (_) { return false; }
}
const clip = (v, max) => String(v || "").slice(0, max);
// The customer's WhatsApp confirmation is written in their browser, so a page left open from before a wording change
// would send the old wording. This puts every confirmation into the current house style whatever page wrote it:
// "Aslm, name." and "Shukran", no map link, no "we'll confirm the exact time" line.
function houseStyle(t) {
  if (!t) return t;
  return t.replace(/^Hi, ([^\n]*)\.\n/, "Aslm, $1.\n")
    .replace(/^Thanks for your Fiori order/m, "Shukran for your Fiori order")
    .replace(/\nhttps:\/\/maps\.google\.com\/\?q=[-\d.,]+(?=\n)/, "")
    .replace(/\n\[We’ll confirm the exact time with you soon\.\]/, "")
    .replace(/\nThanks\n-Fiori Gelato/, "\nShukran\n-Fiori Gelato")
    // every order is paid on the website before it reaches us, so the WhatsApp message leaves out the total and payment lines
    // (the customer's on-screen confirmation still shows them)
    .replace(/^\*(Total[^\n]*|Payment complete[^\n]*|Paid with Voucher[^\n]*)\*$\n?/gm, "")
    .replace(/\n{3,}/g, "\n\n");
}
function orderFor(body, orderNo) {   // the website sends the order written out, with {ORDER} where the number goes
  const o = body && body.order && typeof body.order === "object" ? body.order : {};
  const fill = (t, max) => clip(t, max).split("{ORDER}").join(orderNo);
  const digits = clip(o.phone, 30).replace(/\D/g, "");
  const confirm = houseStyle(fill(o.confirm, 3000));
  return {text: fill(o.text, 4000), confirm, chat: fill(o.chat, 3000), name: clip(o.name, 80), phone: clip(o.phone, 30), email: clip(o.email, 120), how: clip(o.how, 80),
    wa: digits && confirm ? `https://wa.me/${digits}?text=${encodeURIComponent(confirm)}` : ""};
}

// ---------- Vouchers (the "Vouchers" tab of the Responses sheet, through the same Apps Script) ----------
const VOUCHER_CUPS = 4;   // a voucher covers its number of cups (from the Vouchers tab, 4 if not given) and the delivery fee, any distance; extra cups are paid by card
const vcode = (c) => String(c || "").toUpperCase().replace(/\s+/g, "").replace(/[^A-Z0-9-]/g, "").slice(0, 24);
async function script(env, data) {   // a call to the Apps Script that answers with JSON, or null
  if (!env.ORDERS_URL || !env.ORDERS_SECRET) return null;
  try {
    const res = await fetch(env.ORDERS_URL, {method: "POST", redirect: "follow", headers: {"Content-Type": "application/json"}, body: JSON.stringify({secret: env.ORDERS_SECRET, ...data})});
    return await res.json();
  } catch (_) { return null; }
}
const VOUCHER_BAD = "That voucher code isn’t valid, or it has already been used. Please check it, or WhatsApp us.";
async function voucherOk(env, code) {   // the number of cups it covers (0 if not valid), or null when the sheet can't be reached
  if (!code) return 0;
  const out = await script(env, {type: "voucher-check", code});
  if (!out || !out.ok) return null;
  const n = Math.round(Number(out.cups));
  return out.valid ? (n >= 1 && n <= 50 ? n : VOUCHER_CUPS) : 0;
}
async function checkVoucher(request, env, h) {
  let body; try { body = await request.json(); } catch (_) { return json({error: "Bad request"}, 400, h); }
  const ok = await voucherOk(env, vcode(body && body.code));
  if (ok === null) return json({error: "We couldn’t check that voucher just now. Please try again, or WhatsApp us."}, 503, h);
  return ok ? json({ok: true, code: vcode(body.code), cups: ok, delivery: true}, 200, h) : json({error: VOUCHER_BAD}, 404, h);
}

// ---------- Stock (kept in the "Stock" tab of the Responses sheet, through the same Apps Script) ----------
const skey = (n) => String(n || "").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim();
async function stockCounts(env) {   // {flavour: cups}, or null if the sheet can't be reached (then nothing is blocked)
  if (!env.ORDERS_URL || !env.ORDERS_SECRET) return null;
  try {
    const res = await fetch(env.ORDERS_URL, {method: "POST", redirect: "follow", headers: {"Content-Type": "application/json"}, body: JSON.stringify({secret: env.ORDERS_SECRET, type: "stock-get"})});
    const out = await res.json();
    return out && out.ok && out.stock && typeof out.stock === "object" ? out.stock : null;
  } catch (_) { return null; }
}
async function soldOut(env, ctx) {   // cached for a minute so the order page stays quick
  const cache = caches.default, ck = new Request("https://fiori-checkout.internal/stock-v2");
  const hit = await cache.match(ck); if (hit) return hit.json();
  const st = await stockCounts(env);
  // low: flavours down to 10 cups or fewer (10 is the most of one flavour the page allows), so the + button can stop there.
  // The page never shows the number; it only says "No more in stock" when someone tries to add more.
  const low = {}; if (st) Object.keys(st).forEach((k) => { const n = Number(st[k]); if (n > 0 && n <= 10) low[k] = n; });
  const out = {soldOut: st ? Object.keys(st).filter((k) => Number(st[k]) <= 0) : [], low};
  ctx.waitUntil(cache.put(ck, new Response(JSON.stringify(out), {headers: {"Content-Type": "application/json", "Cache-Control": "max-age=60"}})));
  return out;
}

async function createCheckout(request, env, h, ctx) {
  const r = await readCups(request, env, h); if (r.err) return r.err;
  const {body, cups, lines, price} = r;
  const st = await stockCounts(env);   // fresh count at payment time
  if (st) {
    const have = {}; Object.keys(st).forEach((k) => { have[skey(k)] = Number(st[k]) || 0; });
    for (const [name, q] of Object.entries(body.items || {})) {
      const left = have[skey(name)];
      if (Number(q) > 0 && left !== undefined && Number(q) > left)
        return json({error: left <= 0 ? `Sorry, ${name} is out of stock. Please choose another flavour.` : `Sorry, we don’t have enough ${name} for that order. Please choose fewer, or another flavour.`, soldOut: left <= 0 ? name : ""}, 409, h);
    }
  }
  const del = deliveryFor(env, body);
  if (del.missing) return json({error: "Please add your delivery address, and choose it from the suggestions."}, 400, h);
  if (del.broken) return json({error: "We can’t work out delivery just now. Please try again, or WhatsApp us."}, 503, h);
  if (del.unpriced) return json({error: "This address is too far for our delivery service. Please chat with us on WhatsApp."}, 400, h);
  const code = body.voucher ? vcode(body.voucher) : "";
  let covered = 0;
  if (code) {
    const ok = await voucherOk(env, code);
    if (ok === null) return json({error: "We couldn’t check your voucher just now. Please try again, or WhatsApp us."}, 503, h);
    if (!ok) return json({error: VOUCHER_BAD, voucherBad: true}, 409, h);
    covered = Math.min(ok, cups) * price + del.fee;
  }
  const amount = cups * price + del.fee - covered;
  if (code && amount <= 0) {   // the voucher covers everything: no payment page, the order goes straight in
    const orderNo = orderNumber();
    const used = await script(env, {type: "voucher-redeem", code, orderNo});
    if (!used || !used.ok) return json({error: VOUCHER_BAD, voucherBad: true}, 409, h);
    const items = lines.join(", ");
    await notify(env, {type: "order-pending", orderNo, checkoutId: "", total: 0, items, delivery: del.fee / 100, mode: mode(env), voucher: code, ...orderFor(body, orderNo)});
    ctx.waitUntil(notify(env, {type: "order-paid", orderNo, checkoutId: "", total: 0, items, delivery: delLabel(del), mode: mode(env), voucher: code}));
    return json({orderNo, free: true, total: 0, delivery: del.fee / 100, mode: mode(env)}, 200, h);
  }
  const site = (env.SITE_URL || LIVE_ORIGINS[0]).replace(/\/$/, "");
  const back = String(body.returnTo || "").startsWith("http") && mode(env) === "test" ? String(body.returnTo).split("?")[0] : `${site}/order.html`;
  const orderNo = orderNumber();
  const res = await fetch(YOCO, {
    method: "POST",
    headers: {"Content-Type": "application/json", "Authorization": `Bearer ${env.YOCO_SECRET_KEY}`, "Idempotency-Key": crypto.randomUUID()},
    body: JSON.stringify({
      amount,
      currency: "ZAR",
      successUrl: `${back}?paid=${orderNo}`,
      cancelUrl: `${back}?cancelled=${orderNo}`,
      failureUrl: `${back}?failed=${orderNo}`,
      metadata: {orderNo, cups: String(cups), items: lines.join(", ").slice(0, 400), delivery: delLabel(del), zone: del.zone ? String(del.zone) : "", voucher: code},
    }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || !out.redirectUrl) return json({error: "Yoco could not start the payment. Please try again, or WhatsApp us."}, 502, h);
  const total = amount / 100;
  ctx.waitUntil(notify(env, {type: "order-pending", orderNo, checkoutId: out.id, total, items: lines.join(", "), delivery: del.fee / 100, mode: mode(env), voucher: code, ...orderFor(body, orderNo)}));
  return json({orderNo, checkoutId: out.id, redirectUrl: out.redirectUrl, total, delivery: del.fee / 100, deliveryUnpriced: Boolean(del.unpriced), mode: mode(env)}, 200, h);
}

async function checkStatus(url, env, h) {
  const id = url.searchParams.get("id") || "";
  if (!/^ch_[A-Za-z0-9]+$/.test(id)) return json({error: "Bad checkout id"}, 400, h);
  const res = await fetch(`${YOCO}/${id}`, {headers: {"Authorization": `Bearer ${env.YOCO_SECRET_KEY}`}});
  const out = await res.json().catch(() => ({}));
  if (!res.ok) return json({error: "Could not check this payment"}, 502, h);
  return json({status: out.status, paid: out.status === "completed", orderNo: out.metadata && out.metadata.orderNo, mode: mode(env)}, 200, h);
}

// Yoco says a payment went through: never trust the message itself, ask Yoco about that checkout with our own key
async function yocoWebhook(request, env, ctx) {
  let ev; try { ev = await request.json(); } catch (_) { return new Response("bad", {status: 400}); }
  if (!ev || ev.type !== "payment.succeeded") return new Response("ok");
  const id = ev.payload && ev.payload.metadata && ev.payload.metadata.checkoutId;
  if (!/^ch_[A-Za-z0-9]+$/.test(String(id || ""))) return new Response("ok");
  const res = await fetch(`${YOCO}/${id}`, {headers: {"Authorization": `Bearer ${env.YOCO_SECRET_KEY}`}});
  const co = await res.json().catch(() => ({}));
  if (!res.ok || co.status !== "completed") return new Response("not completed", {status: 202});
  const m = co.metadata || {};
  const sent = await notify(env, {type: "order-paid", orderNo: m.orderNo || "", checkoutId: id, total: (Number(co.amount) || 0) / 100, items: m.items || "", delivery: m.delivery || "", mode: mode(env), voucher: m.voucher || ""});
  return sent ? new Response("ok") : new Response("could not record", {status: 500});   // a 500 makes Yoco try again later
}
async function registerWebhook(url, env) {
  if (!env.ORDERS_SECRET || url.searchParams.get("key") !== env.ORDERS_SECRET) return json({error: "Not allowed"}, 403, {});
  const target = `${url.origin}/yoco-webhook`, auth = {"Authorization": `Bearer ${env.YOCO_SECRET_KEY}`, "Content-Type": "application/json"};
  const list = await fetch("https://payments.yoco.com/api/webhooks", {headers: auth}).then((r) => r.json()).catch(() => null);
  const have = list && (list.subscriptions || list.webhooks || list.data || (Array.isArray(list) ? list : []));
  if (Array.isArray(have) && have.some((w) => w && w.url === target)) return json({ok: true, already: true, url: target, mode: mode(env)}, 200, {});
  const res = await fetch("https://payments.yoco.com/api/webhooks", {method: "POST", headers: auth, body: JSON.stringify({name: "fiori-orders", url: target})});
  const out = await res.json().catch(() => ({}));
  return json(res.ok ? {ok: true, id: out.id, url: out.url || target, mode: mode(env)} : {ok: false, status: res.status, error: out.description || out.message || "Yoco refused"}, res.ok ? 200 : 502, {});   // the signing secret is never shown
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), h = cors(request, env);
    if (request.method === "OPTIONS") return new Response(null, {status: 204, headers: h});
    if (url.pathname === "/" && request.method === "GET")
      return new Response(`Fiori checkout is running (${mode(env)} mode). Delivery: free within 15 km, R50 to 25 km${kitchen(env) ? "" : " (KITCHEN not set up)"}. Order emails and stock: ${env.ORDERS_URL && env.ORDERS_SECRET ? "on" : "not set up"}.`, {headers: {"Content-Type": "text/plain; charset=utf-8"}});
    if (!env.YOCO_SECRET_KEY) return json({error: "Checkout is not set up yet"}, 503, h);
    if (url.pathname === "/checkout" && request.method === "POST") {
      if (!h["Access-Control-Allow-Origin"]) return json({error: "Not allowed"}, 403, h);   // only the Fiori website may start payments
      return createCheckout(request, env, h, ctx);
    }
    if (url.pathname === "/voucher" && request.method === "POST") {
      if (!h["Access-Control-Allow-Origin"]) return json({error: "Not allowed"}, 403, h);
      return checkVoucher(request, env, h);
    }
    if (url.pathname === "/quote" && request.method === "POST") {
      if (!h["Access-Control-Allow-Origin"]) return json({error: "Not allowed"}, 403, h);
      return quote(request, env, h);
    }
    if (url.pathname === "/status" && request.method === "GET") return checkStatus(url, env, h);
    if (url.pathname === "/stock" && request.method === "GET") return json(await soldOut(env, ctx), 200, h);
    if (url.pathname === "/yoco-webhook" && request.method === "POST") return yocoWebhook(request, env, ctx);
    if (url.pathname === "/admin/register-webhook") return registerWebhook(url, env);
    return json({error: "Not found"}, 404, h);
  },
};
