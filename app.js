{
  "use strict";
  /* ---------- fill these in when they're ready ---------- */
  const CHECKOUT_URL = "https://fiori-checkout.cpt-489.workers.dev";   // the Cloudflare checkout service, e.g. https://fiori-checkout.<name>.workers.dev, once it is set up
  /* flavour reviews land in the "Flavour reviews" tab of the Responses sheet in the Fiori Drive, through a small Google Apps Script web app.
     Paste its /exec address here once it's deployed; until then, feedback is emailed to us instead. */
  const FEEDBACK_SHEET_URL = "https://script.google.com/macros/s/AKfycbzttuCjkqaqygTF567Q-MYDLlpSKNjB7fJdx4CeIONWC6O5xzANMaF87eucBRp3vYKJ/exec";
  /* Google address suggestions (Places API, New). A browser key, locked in Google Cloud to fiori-gelato.co.za and to the Places API.
     Until it's filled in, the address box uses the free OpenStreetMap search instead. */
  const GOOGLE_PLACES_KEY = "AIzaSyBKiahcLK8UdYRU5whdjZYatgp0PlmBshk";
  const CONTACT = {                              // contact messages are emailed through FormSubmit, once activated on the live site
    endpoint: "https://formsubmit.co/ajax/cpt@fiori-gelato.co.za",
    liveHosts: ["fiori-gelato.co.za", "www.fiori-gelato.co.za"],
  };
  const PRICE = 50, MIN_CUPS = 4, MAX_EACH = 10;   // more than 10 of one flavour is a large order, arranged by WhatsApp or email
  const WA_NUMBER = "27615226675";                // rand per 120 ml cup, minimum cups per order

  const root = document.documentElement, body = document.body;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const buzz = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {} };

  /* ---------- opening: the gold protea pulses on cream; hold; lift gently. Once per visit. ---------- */
  (() => {
    if (!root.classList.contains("intro-on")) return;
    const bg = $(".intro-bg"), hold = reduce ? 900 : 2400;
    let shown = false, gone = false;
    const lift = () => { if (gone) return; gone = true; root.classList.add("intro-out"); };
    const show = () => {
      if (shown) return; shown = true;
      requestAnimationFrame(() => { root.classList.add("intro-ready"); setTimeout(lift, hold + 900); });
    };
    if (bg) {
      const go = () => (bg.decode ? bg.decode().catch(() => {}) : Promise.resolve()).then(show);
      if (bg.complete && bg.naturalWidth) go(); else { bg.addEventListener("load", go, {once: true}); bg.addEventListener("error", show, {once: true}); }
    } else show();
    setTimeout(show, 1600);   // a slow line: show the protea on cream rather than wait
    setTimeout(lift, 6000);   // never hold anyone longer than this
  })();

  /* ---------- the bar: glass once you scroll; on home the wordmark arrives after the big name ---------- */
  (() => {
    const bar = $(".bar"); if (!bar) return;
    const onScroll = () => bar.classList.toggle("scrolled", scrollY > 8);
    addEventListener("scroll", onScroll, {passive: true}); onScroll();
    const heroLogo = $(".hero-logo");
    if (heroLogo && "IntersectionObserver" in window) {
      const markObs = new IntersectionObserver(([e]) => bar.classList.toggle("show-mark", !e.isIntersecting), {rootMargin: "-64px 0px 0px 0px"});
      markObs.observe(heroLogo);
    } else bar.classList.add("show-mark");
  })();

  /* ---------- the menu: two lines that become a cross; a lit sheet that grows from the button ---------- */
  (() => {
    const btns = $$("button.burger"), btn = btns[0], sheet = $(".sheet"); if (!btn || !sheet) return;
    const links = $$("a", sheet);
    sheet.setAttribute("inert", ""); sheet.setAttribute("aria-hidden", "true");
    let lastFocus = null;
    const open = () => {
      lastFocus = document.activeElement;
      body.classList.add("menu-open"); btns.forEach((b) => { b.setAttribute("aria-expanded", "true"); b.setAttribute("aria-label", "Close menu"); });
      sheet.removeAttribute("inert"); sheet.setAttribute("aria-hidden", "false");
      root.style.overflow = "hidden"; buzz(8);
      setTimeout(() => { const cur = $('a[aria-current="page"]', sheet) || links[0]; if (cur) cur.focus({preventScroll: true}); }, reduce ? 0 : 220);
    };
    const close = (restore = true) => {
      body.classList.remove("menu-open"); btns.forEach((b) => { b.setAttribute("aria-expanded", "false"); b.setAttribute("aria-label", "Open menu"); });
      sheet.setAttribute("inert", ""); sheet.setAttribute("aria-hidden", "true");
      root.style.overflow = "";
      if (restore && lastFocus && lastFocus.focus) lastFocus.focus({preventScroll: true});
    };
    btns.forEach((b) => b.addEventListener("click", () => (body.classList.contains("menu-open") ? close() : open())));
    document.addEventListener("keydown", (e) => {
      if (!body.classList.contains("menu-open")) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      if (e.key === "Tab") {
        const items = [btn, ...links]; const i = items.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); items[items.length - 1].focus(); }
        else if (!e.shiftKey && i === items.length - 1) { e.preventDefault(); items[0].focus(); }
      }
    });
    links.forEach((a) => a.addEventListener("click", () => { if (a.target !== "_blank") close(false); }));
  })();

  /* ---------- one entrance: things rise into place as they reach the screen ---------- */
  (() => {
    const els = $$(".rv, .ph");
    if (!("IntersectionObserver" in window) || reduce) { els.forEach((e) => e.classList.add("in")); return; }
    const revealObs = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); revealObs.unobserve(e.target); } }), {rootMargin: "0px 0px -6% 0px", threshold: .01});
    els.forEach((el) => revealObs.observe(el));
  })();

  /* ---------- home: the five making photos slide sideways as you scroll down. The scroll length is set in CSS (svh, so phones don't jump
     when the address bar moves); this only moves the track, and measures again only when the width changes. ---------- */
  (() => {
    const sec = $(".making"); if (!sec || reduce) return;
    const track = $(".mk-track", sec);
    let dist = 0, top = 0, w = 0, ticking = false;
    const paint = () => {
      ticking = false;
      const p = Math.min(1, Math.max(0, (scrollY - top) / (dist || 1)));
      track.style.transform = `translate3d(${(-p * dist).toFixed(1)}px,0,0)`;
    };
    const measure = () => {
      w = innerWidth;
      dist = Math.max(0, track.scrollWidth - document.documentElement.clientWidth);
      top = sec.getBoundingClientRect().top + scrollY;
      paint();
    };
    addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(paint); } }, {passive: true});
    addEventListener("resize", () => { if (innerWidth !== w) measure(); });
    addEventListener("load", measure, {once: true});
    measure();
    /* only scrolling down moves the photos; sideways swipes and drags do nothing here */
    $(".mk-pin", sec).addEventListener("dragstart", (e) => e.preventDefault());
  })();

  /* ---------- flavours: hover a strip (or tap it) and that flavour fills the panel as a close-up swirl, its description over it ---------- */
  (() => {
    const wrap = $(".fwrap"); if (!wrap) return;
    const panel = $("#fdesc"), nm = $("#fdescName"), tx = $("#fdescText"), close = $(".fdesc-close", panel), btns = $$(".frow", wrap);
    let pinned = null;
    const warm = () => { const m = matchMedia("(max-width: 700px)").matches ? "-m" : ""; btns.forEach((b) => { const im = new Image(); im.decoding = "async"; im.src = `assets/swirl/${b.dataset.swirl}${m}.jpg`; }); };
    addEventListener("load", () => ("requestIdleCallback" in window ? requestIdleCallback(warm, {timeout: 2500}) : setTimeout(warm, 1200)), {once: true});
    const fill = (b) => { wrap.classList.add("is-showing"); panel.style.setProperty("--sw", `url("assets/swirl/${b.dataset.swirl}.jpg")`); panel.style.setProperty("--swm", `url("assets/swirl/${b.dataset.swirl}-m.jpg")`); panel.dataset.tone = b.dataset.tone; nm.textContent = b.dataset.name; tx.textContent = ""; b.dataset.desc.split("\n").forEach((line) => { const sp = document.createElement("span"); sp.className = "fdesc-line"; sp.textContent = line; tx.append(sp); }); btns.forEach((x) => x.setAttribute("aria-expanded", x === b ? "true" : "false")); };
    const hide = () => { panel.classList.remove("is-open", "is-hover"); wrap.classList.remove("is-showing"); btns.forEach((x) => x.setAttribute("aria-expanded", "false")); const p = pinned; pinned = null; return p; };
    const pin = (b) => { fill(b); pinned = b; panel.classList.remove("is-hover"); panel.classList.add("is-open"); close.focus({preventScroll: true}); };
    btns.forEach((b) => {
      b.addEventListener("pointerenter", (e) => { if (e.pointerType !== "mouse" || pinned) return; fill(b); panel.classList.add("is-open", "is-hover"); });
      b.addEventListener("click", () => pin(b));
    });
    wrap.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !pinned) hide(); });
    panel.addEventListener("click", () => { const p = hide(); if (p) p.focus({preventScroll: true}); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && panel.classList.contains("is-open")) { const p = hide(); if (p) p.focus({preventScroll: true}); } });
  })();

  /* ---------- home: the slideshow crossfades on a loop; swipe, dots and a pause button; still for reduced motion ---------- */
  (() => {
    const root = $(".slider"); if (!root) return;
    const slides = $$(".slide", root), dots = $$(".dot", root), pauseBtn = $(".slider-pause", root), stage = $(".slides", root);
    let i = 0, timer = 0, paused = reduce, hover = false, seen = true;
    const show = (n) => {
      i = (n + slides.length) % slides.length;
      slides.forEach((s, k) => { s.classList.toggle("is-on", k === i); s.setAttribute("aria-hidden", k === i ? "false" : "true"); const im = $("img", s); if (im && k === (i + 1) % slides.length) im.loading = "eager"; });
      dots.forEach((d, k) => d.setAttribute("aria-current", k === i ? "true" : "false"));
    };
    const tick = () => { clearTimeout(timer); if (!paused && !hover && seen && !document.hidden) timer = setTimeout(() => { show(i + 1); tick(); }, 5200); };
    const setPaused = (p) => { paused = p; pauseBtn.setAttribute("aria-pressed", p ? "true" : "false"); pauseBtn.setAttribute("aria-label", p ? "Play the slideshow" : "Pause the slideshow"); tick(); };
    dots.forEach((d, k) => d.addEventListener("click", () => { show(k); tick(); }));
    pauseBtn.addEventListener("click", () => setPaused(!paused));
    root.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { hover = true; tick(); } });
    root.addEventListener("pointerleave", () => { hover = false; tick(); });
    root.addEventListener("focusin", () => { hover = true; tick(); });
    root.addEventListener("focusout", () => { hover = false; tick(); });
    let x0 = null;
    stage.addEventListener("pointerdown", (e) => { x0 = e.clientX; });
    stage.addEventListener("pointerup", (e) => { if (x0 === null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 40) { show(i + (dx < 0 ? 1 : -1)); tick(); } });
    stage.addEventListener("pointercancel", () => { x0 = null; });
    root.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") { show(i + 1); tick(); } else if (e.key === "ArrowLeft") { show(i - 1); tick(); } });
    document.addEventListener("visibilitychange", tick);
    if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { seen = e.isIntersecting; tick(); }, {threshold: .2}).observe(root);
    show(0); setPaused(reduce);
  })();

  /* ---------- home: the photographs drift at slightly different speeds ---------- */
  (() => {
    const figs = $$(".photos .ph"); if (!figs.length || reduce) return;
    const wide = matchMedia("(min-width: 820px)");
    const depth = [-28, 22, -14];
    let ticking = false;
    const draw = () => {
      ticking = false;
      if (!wide.matches) { figs.forEach((f) => { f.style.transform = ""; }); return; }
      const vh = innerHeight;
      figs.forEach((f, i) => {
        const r = f.getBoundingClientRect();
        const t = Math.max(-1, Math.min(1, ((r.top + r.height / 2) - vh / 2) / vh));
        f.style.transform = `translate3d(0, ${(t * depth[i % depth.length]).toFixed(2)}px, 0)`;
      });
    };
    const req = () => { if (!ticking) { ticking = true; requestAnimationFrame(draw); } };
    addEventListener("scroll", req, {passive: true}); addEventListener("resize", req); req();
  })();

  /* ---------- flavours: a photograph rides beside the list, level with the pointer ---------- */
  (() => {
    const list = $(".flist"); if (!list || !list.querySelector(".frow[data-photo]") || !finePointer || reduce) return;
    const card = document.createElement("div"); card.className = "follow"; card.setAttribute("aria-hidden", "true");
    const img = document.createElement("img"); img.alt = ""; card.appendChild(img); body.appendChild(card);
    let x = 0, y = 0, tx = 0, ty = 0, s = .94, raf = 0, on = false, placed = false;
    const aim = (e) => {
      const r = $(".frow", list).getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight;
      tx = r.right - w - 8;
      ty = Math.max(84, Math.min(innerHeight - h - 16, e.clientY - h / 2));
      if (!placed) { x = tx; y = ty; placed = true; }
    };
    const loop = () => {
      x += (tx - x) * .18; y += (ty - y) * .14; s += ((on ? 1 : .94) - s) * .16;
      card.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${s.toFixed(3)})`;
      const busy = on ? (Math.abs(ty - y) > .3 || Math.abs(tx - x) > .3 || Math.abs(1 - s) > .002) : Math.abs(s - .94) > .002;
      raf = busy ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
    $$(".frow", list).forEach((row) => {
      row.addEventListener("pointerenter", (e) => {
        if (img.getAttribute("src") !== row.dataset.photo) img.src = row.dataset.photo;
        aim(e); on = true; card.classList.add("on"); kick();
      });
    });
    list.addEventListener("pointermove", (e) => { if (on) { aim(e); kick(); } });
    list.addEventListener("pointerleave", () => { on = false; placed = false; card.classList.remove("on"); kick(); });
  })();

  /* ---------- direct orders ---------- */
  const phoneOk = (raw) => {
    let d = String(raw || "").replace(/[\s\-().]/g, "");
    if (/^00\d+$/.test(d)) d = "+" + d.slice(2);
    let sa = null;
    if (/^0\d{9}$/.test(d)) sa = d.slice(1); else if (/^27\d{9}$/.test(d)) sa = d.slice(2); else if (/^\+27\d{9}$/.test(d)) sa = d.slice(3);
    if (sa) return "+27 " + sa.slice(0, 2) + " " + sa.slice(2, 5) + " " + sa.slice(5);
    if (/^\+[1-9]\d{7,14}$/.test(d)) return d;
    return null;
  };
  (() => {
    const form = $("#orderForm"); if (!form) return;
    const cups = {};
    const rows = $$(".cup", form);
    const total = $("#total"), hint = $("#hint"), send = $("#send"), msg = $("#msg"), big = $("#bigOrder");
    try { Object.assign(cups, JSON.parse(localStorage.getItem("fiori-cups") || "{}")); } catch (_) {}
    const ids = rows.map((r) => r.dataset.id);
    Object.keys(cups).forEach((k) => { if (!ids.includes(k) || !(cups[k] > 0)) delete cups[k]; });
    const count = () => Object.values(cups).reduce((s, n) => s + n, 0);
    const rand = (n) => "R" + (n * PRICE).toLocaleString("en-ZA");
    let addrSpot = null;   // the chosen address's exact spot, when a suggestion was picked
    /* delivery fee: the checkout service works it out from the chosen address (POST /quote) and charges it again at checkout.
       The kitchen's location is never in this file. Promotion (Dec 2026): free within 15 km, R50 flat up to 25 km, too far beyond. */
    let delFee = 0, delState = "none", delSeq = 0;   // state: none | pending | ok | far | unknown
    const isDelivery = () => { const u = $("#howUber"); return Boolean(u && u.checked); };
    const money = (r) => "R" + Math.round(r).toLocaleString("en-ZA");
    /* a voucher covers its number of cups (4 or 6, from the Vouchers tab) and the delivery fee (any distance); extra cups are paid by card */
    let voucher = null, VOUCHER_CUPS = 4;
    const covered = (c) => voucher ? Math.min(VOUCHER_CUPS, c) * PRICE + (isDelivery() ? delFee : 0) : 0;
    const grand = (c) => c * PRICE + (isDelivery() ? delFee : 0) - covered(c);
    const name = $("#oName"), surname = $("#oSurname"), email = $("#oEmail"), phone = $("#oPhone"), note = $("#oNote");
    const fullName = () => `${name.value.trim()} ${surname.value.trim()}`.trim();
    /* the cart bar: rides along the bottom once a cup is added, steps aside when the total itself is on screen */
    const cartbar = $("#cartbar"), cartTotal = $("#cartTotal"), cartGo = $("#cartGo");
    let totalInView = false;
    const syncCart = () => {
      if (!cartbar) return;
      const show = count() > 0 && !totalInView;
      cartbar.classList.toggle("on", show);
      cartbar.setAttribute("aria-hidden", show ? "false" : "true");
      cartGo.tabIndex = show ? 0 : -1;
    };
    if (cartbar && "IntersectionObserver" in window) {
      const seen = new Set();
      const cartObs = new IntersectionObserver((es) => { es.forEach((e) => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target))); totalInView = seen.size > 0; syncCart(); });
      [$(".summary", form), $(".foot")].forEach((el) => el && cartObs.observe(el));
    }
    if (cartGo) cartGo.addEventListener("click", () => {
      const step = count() < MIN_CUPS ? $(".cups", form) : $("#oName");
      if (count() >= MIN_CUPS && name.value.trim() && phone.value.trim()) { form.requestSubmit(); return; }
      step.scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "center"});
      if (count() < MIN_CUPS) msg.textContent = `Choose at least ${MIN_CUPS} cups, mixed however you like.`;
      else setTimeout(() => (name.value.trim() ? phone : name).focus({preventScroll: true}), reduce ? 0 : 450);
    });
    /* more than 10 of one flavour: a note pops up pointing them to WhatsApp */
    let bigFrom = null;
    const closeBig = () => { big.hidden = true; if (bigFrom) bigFrom.focus({preventScroll: true}); bigFrom = null; };
    const openBig = (from, flavour) => {
      bigFrom = from;
      $("#bigOrderWa").href = `https://wa.me/${WA_NUMBER}?text=` + encodeURIComponent(`Hi Fiori, I’d like to place a large order, including more than 10 ${flavour}.`);
      big.hidden = false; $("#bigOrderWa").focus({preventScroll: true}); buzz([12, 40, 12]);
    };
    if (big) {
      $("#bigOrderClose").addEventListener("click", closeBig);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !big.hidden) closeBig(); });
    }
    const syncSend = () => { const c = count(); send.textContent = c >= MIN_CUPS ? (grand(c) === 0 ? "Place order" : `Pay ${money(grand(c))}`) : (voucher ? "Place order" : "Pay"); };
    /* stock: the checkout service says which flavours are out (never the counts). Those can't be added and say "Out of stock". */
    const markOut = (flavour) => {
      const r = rows.find((x) => x.dataset.name === flavour); if (!r || r.classList.contains("cup--out")) return;
      r.classList.add("cup--out"); delete cups[r.dataset.id];
      const tag = document.createElement("em"); tag.className = "cup-out"; tag.textContent = "Out of stock. New batches will be churned soon."; $(".cup-name", r).append(tag);
      $(".plus", r).setAttribute("aria-label", `${r.dataset.name} is out of stock. New batches will be churned soon.`);
    };
    /* low stock: the service also says how many are left of a flavour that is down to 10 or fewer. The number is never shown;
       a customer who tries to add more than that just sees "No more in stock" under the flavour. */
    const LIMIT = {};
    const maxNote = (r, on) => { const em = $(".cup-max", r); if (em) em.textContent = on ? "No more in stock" : ""; };
    rows.forEach((r) => { const em = document.createElement("em"); em.className = "cup-max"; em.setAttribute("aria-live", "polite"); $(".cup-name", r).append(em); });
    const setLimit = (flavour, n) => {
      const r = rows.find((x) => x.dataset.name === flavour); if (!r) return;
      LIMIT[r.dataset.id] = n;
      if ((cups[r.dataset.id] || 0) > n) { cups[r.dataset.id] = n; maxNote(r, true); }   // a cart saved earlier, with more than is left now
    };
    if (CHECKOUT_URL) fetch(CHECKOUT_URL.replace(/\/$/, "") + "/stock").then((r) => r.json()).then((j) => { (j.soldOut || []).forEach(markOut); Object.entries(j.low || {}).forEach(([f, n]) => setLimit(f, Number(n))); render(); }).catch(() => {});
    const render = (changed) => {
      rows.forEach((r) => {
        const n = cups[r.dataset.id] || 0, out = $("output", r);
        $(".minus", r).disabled = n === 0; $(".plus", r).disabled = r.classList.contains("cup--out");
        if (out.textContent !== String(n)) { out.textContent = n; if (r.dataset.id === changed && !reduce) { out.classList.remove("pop"); void out.offsetWidth; out.classList.add("pop"); } }
      });
      const c = count();
      total.textContent = c ? `${c} ${c === 1 ? "cup" : "cups"}, ${rand(c)}${isDelivery() && delFee ? ` + delivery ${money(delFee)}` : isDelivery() && delState === "ok" ? " + free delivery" : ""}${voucher ? `\nless voucher ${money(covered(c))}` : ""}` : "No cups yet";
      hint.textContent = c >= MIN_CUPS ? "your flavours, your mix." : "";
      try { localStorage.setItem("fiori-cups", JSON.stringify(cups)); } catch (_) {}
      if (voucher) { const vm = $("#vMsg"); if (vm) vm.textContent = `Voucher applied: ${VOUCHER_CUPS} cups${isDelivery() ? " and delivery are" : " are"} covered.${c > VOUCHER_CUPS ? "\nAny extra cups are paid by card." : c < VOUCHER_CUPS ? `\nYou can choose up to ${VOUCHER_CUPS} cups at no cost.` : ""}`; }
      if (cartTotal) { cartTotal.textContent = total.textContent; syncCart(); }
      syncSend();
    };
    form.addEventListener("click", (e) => {
      const b = e.target.closest(".stepper button"); if (!b || b.disabled) return;
      const id = b.closest(".cup").dataset.id, row = b.closest(".cup");
      if (b.classList.contains("plus") && LIMIT[id] !== undefined && (cups[id] || 0) >= LIMIT[id]) { maxNote(row, true); buzz([12, 40, 12]); return; }
      if (b.classList.contains("minus")) maxNote(row, false);
      if (b.classList.contains("plus") && (cups[id] || 0) >= MAX_EACH) { openBig(b, b.closest(".cup").dataset.name); return; }
      const n = Math.max(0, Math.min(MAX_EACH, (cups[id] || 0) + (b.classList.contains("minus") ? -1 : 1)));
      if (n) cups[id] = n; else delete cups[id];
      render(id); buzz(10);
    });
    render();
    /* the thank-you band: the same confirmation we send on WhatsApp, shown on the page (WhatsApp's *bold* becomes bold) */
    const band = $("#paidBand"), bandTitle = $("#paidTitle"), bandText = $("#paidText");
    const showConfirmed = (pending, paidNo) => {
      const done = pending.text.replace("Payment: Card (Yoco)", "Payment: Paid by card (Yoco)");
      band.hidden = false; document.body.classList.add("order-done");   // only the confirmation shows; the menu still leads to the rest of the site
      bandTitle.textContent = `Thank you${pending.name ? ", " + pending.name.split(/\s+/)[0] : ""}. Order ${paidNo} is confirmed.`;
      bandText.hidden = false; bandText.textContent = "We’ll send your order confirmation on WhatsApp shortly. Questions in the meantime? Message us.";
      const box = $("#paidConfirm");
      if (box && pending.confirm) {
        box.textContent = "";
        /* on screen it opens and closes with "Thanks"; only the WhatsApp message to the customer says "Aslm" and "Shukran" */
        const screen = pending.confirm.replace(/^(Aslm|Hi), [^\n]*\n/, "").replace(/^Shukran for your/m, "Thanks for your").replace(/^Shukran$/m, "Thanks");
        screen.replace(/FIO-(\d+)-(\d+)/g, "FIO\u2011$1\u2011$2").split("\n").forEach((line) => {
          const p = document.createElement("p"); if (!line.trim()) p.className = "gap";
          if (/^https:\/\/maps\.google\.com\/\?q=[-\d.,]+$/.test(line)) { const a = document.createElement("a"); a.href = line; a.target = "_blank"; a.rel = "noopener"; a.textContent = "View on Google Maps"; p.append(a); box.append(p); return; }
          line.split(/(\*[^*]+\*)/).forEach((part) => { if (!part) return; if (/^\*[^*]+\*$/.test(part)) { const b = document.createElement("strong"); b.textContent = part.slice(1, -1); p.append(b); } else p.append(part); });
          box.append(p);
        });
        box.hidden = false; bandTitle.textContent = "Order Confirmation"; bandText.hidden = true;
      }
      $("#paidWa").href = `https://wa.me/${WA_NUMBER}?text=` + encodeURIComponent(pending.chat || done);
      Object.keys(cups).forEach((k) => delete cups[k]); render();
      try { localStorage.removeItem("fiori-pending"); } catch (_) {}
      band.scrollIntoView({block: "start"}); band.focus({preventScroll: true}); buzz(30);
    };
    /* back from Yoco: confirm the payment with the checkout service, then thank them */
    (() => {
      const q = new URLSearchParams(location.search), paidNo = q.get("paid"), badNo = q.get("cancelled") || q.get("failed");
      let pending = null; try { pending = JSON.parse(localStorage.getItem("fiori-pending") || "null"); } catch (_) {}
      if (badNo) { msg.textContent = "Your payment didn’t go through, so nothing was charged. Your cups are still here when you’re ready."; return; }
      if (!paidNo || !pending || pending.orderNo !== paidNo || !CHECKOUT_URL) return;
      band.hidden = false; bandTitle.textContent = "Checking your payment…"; bandText.textContent = `Order ${paidNo}`;
      band.scrollIntoView({block: "start"});
      let tries = 0;
      const check = () => fetch(CHECKOUT_URL.replace(/\/$/, "") + "/status?id=" + encodeURIComponent(pending.checkoutId)).then((r) => r.json()).then((j) => {
        if (j.paid) showConfirmed(pending, paidNo);
        else if (++tries < 6) setTimeout(check, 2500);
        else { bandTitle.textContent = "We’re still confirming your payment."; bandText.textContent = `Please WhatsApp us your order number, ${paidNo}, and we’ll check it for you.`; }
      }).catch(() => { bandTitle.textContent = "We couldn’t confirm your payment just now."; bandText.textContent = `Please WhatsApp us your order number, ${paidNo}.`; });
      check();
    })();
    const addrBox = $("#addrBox"), addr = $("#oAddr");
    const syncAddr = () => { const on = $("#howUber").checked; addrBox.hidden = !on; return on; };
    $$('input[name="how"]', form).forEach((r) => r.addEventListener("change", syncAddr));
    syncAddr();
    /* address suggestions as they type, kept to greater Cape Town: Google when its key is in, otherwise Photon (OpenStreetMap) */
    (() => {
      const list = $("#addrList"); if (!list) return;
      let timer = 0, items = [], active = -1, seq = 0;
      const close = () => { list.hidden = true; list.innerHTML = ""; items = []; active = -1; addr.setAttribute("aria-expanded", "false"); addr.removeAttribute("aria-activedescendant"); };
      const label = (p) => {
        const street = p.street ? [p.housenumber, p.street].filter(Boolean).join(" ") : (p.name || "");
        const first = p.name && p.street && p.name !== p.street && !p.housenumber ? `${p.name}, ${street}` : street;
        return [first, p.district || p.locality, p.city || p.county, p.postcode].filter((v, i, a) => v && a.indexOf(v) === i).join(", ");
      };
      const CPT = {low: {latitude: -34.36, longitude: 18.30}, high: {latitude: -33.47, longitude: 18.95}};
      const newToken = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
      let token = newToken();
      const google = async (q) => {
        const r = await fetch("https://places.googleapis.com/v1/places:autocomplete", {method: "POST", headers: {"Content-Type": "application/json", "X-Goog-Api-Key": GOOGLE_PLACES_KEY},
          body: JSON.stringify({input: q, sessionToken: token, includedRegionCodes: ["za"], locationRestriction: {rectangle: CPT}, languageCode: "en"})});
        if (!r.ok) throw new Error("no");
        const j = await r.json();
        return (j.suggestions || []).map((s) => s.placePrediction).filter(Boolean).map((p) => ({text: p.text && p.text.text, id: p.placeId})).filter((o) => o.text);
      };
      const photon = async (q) => {
        const r = await fetch("https://photon.komoot.io/api/?limit=6&lang=en&bbox=18.30,-34.36,18.95,-33.47&q=" + encodeURIComponent(q + " Cape Town"));
        if (!r.ok) throw new Error("no");
        const j = await r.json(), seen = new Set(), out = [];
        (j.features || []).forEach((f) => { const t = label(f.properties || {}); if (t && !seen.has(t)) { seen.add(t); out.push({text: t, ll: f.geometry && f.geometry.coordinates}); } });
        return out;
      };
      const pick = async (i) => {
        const it = items[i]; if (!it) return;
        addr.value = it.text; close(); addr.focus();
        addrSpot = it.ll ? {lat: it.ll[1], lng: it.ll[0]} : null;
        if (it.id && GOOGLE_PLACES_KEY) {   // the full, tidy address and the exact spot, for the order, the delivery zone and the courier
          try {
            const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(it.id)}?sessionToken=${encodeURIComponent(token)}`, {headers: {"X-Goog-Api-Key": GOOGLE_PLACES_KEY, "X-Goog-FieldMask": "formattedAddress,location"}});
            if (r.ok) { const d = await r.json(); if (d.formattedAddress) addr.value = d.formattedAddress; if (d.location) addrSpot = {lat: d.location.latitude, lng: d.location.longitude}; }
          } catch (_) {}
          token = newToken();
        }
        addr.dispatchEvent(new CustomEvent("fiori:addr"));
      };
      const mark = (i) => {
        active = i;
        $$("li", list).forEach((li, k) => li.setAttribute("aria-selected", k === i ? "true" : "false"));
        if (i >= 0) addr.setAttribute("aria-activedescendant", `addrOpt${i}`); else addr.removeAttribute("aria-activedescendant");
      };
      const show = (found) => {
        items = found; list.innerHTML = "";
        found.forEach((o, i) => {
          const li = document.createElement("li"); li.id = `addrOpt${i}`; li.setAttribute("role", "option"); li.setAttribute("aria-selected", "false"); li.textContent = o.text;
          li.addEventListener("pointerdown", (e) => { e.preventDefault(); pick(i); });
          list.appendChild(li);
        });
        list.hidden = !found.length; addr.setAttribute("aria-expanded", found.length ? "true" : "false"); active = -1;
      };
      addr.addEventListener("input", () => {
        clearTimeout(timer);
        const q = addr.value.trim(); if (q.length < 3) { close(); return; }
        timer = setTimeout(async () => {
          const mine = ++seq;
          addrSpot = null;
          try {
            let out = [];
            if (GOOGLE_PLACES_KEY) { try { out = await google(q); } catch (_) { out = await photon(q); } } else out = await photon(q);
            if (mine !== seq) return;
            show(out.slice(0, 5));
          } catch (_) { close(); }
        }, 250);
      });
      addr.addEventListener("keydown", (e) => {
        if (list.hidden) return;
        if (e.key === "ArrowDown") { e.preventDefault(); mark(Math.min(items.length - 1, active + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); mark(Math.max(-1, active - 1)); }
        else if (e.key === "Enter" && active >= 0) { e.preventDefault(); pick(active); }
        else if (e.key === "Escape") { close(); }
      });
      addr.addEventListener("blur", () => setTimeout(close, 120));
    })();
    const delNote = $("#delNote");
    const DEL_HINT = "Start typing and then select your address to see the delivery fee.";
    const priceDelivery = () => {
      if (!delNote) return;
      const mine = ++delSeq;
      delFee = 0; delNote.classList.remove("del-note--far");
      if (!isDelivery() || !addrSpot) { delState = "none"; delNote.textContent = DEL_HINT; render(); return; }
      if (!live) { delState = "unknown"; delNote.textContent = "This is the preview, so the delivery fee can’t be worked out here. On fiori-gelato.co.za: free within 15 km, R50 further out."; render(); return; }
      delState = "pending"; delNote.textContent = "Working out your delivery fee…"; render();
      api("/quote", {lat: addrSpot.lat, lng: addrSpot.lng}).then((j) => {
        if (mine !== delSeq) return;
        if (j.far) {
          delState = "far"; delNote.classList.add("del-note--far");
          const wa = `https://wa.me/${WA_NUMBER}?text=` + encodeURIComponent(`Hi, Fiori.\n\nI’d like to order, but my address is outside your delivery area:\n- ${addr.value.trim()}`);
          delNote.innerHTML = `This address is too far for our delivery service. Please <a href="${wa}" target="_blank" rel="noopener">chat with us on WhatsApp</a> and we’ll help find the best way to get it delivered to you.`;
        } else {
          delFee = Number(j.fee) || 0; delState = "ok";
          delNote.textContent = delFee ? `Delivery to this address: ${money(delFee)}. It’s added to your total.` : "Delivery to this address is free.";
        }
        render();
      }).catch(() => {
        if (mine !== delSeq) return;
        delState = "unknown"; delNote.textContent = "We couldn’t work out the delivery fee just now. You’ll see it on the payment page: free within 15 km, R50 further out.";
        render();
      });
    };
    addr.addEventListener("fiori:addr", priceDelivery);
    addr.addEventListener("input", () => { addrSpot = null; if (delState !== "none") { delSeq++; delFee = 0; delState = "none"; delNote.classList.remove("del-note--far"); delNote.textContent = DEL_HINT; render(); } });
    $$('input[name="how"]', form).forEach((r) => r.addEventListener("change", priceDelivery));
    const gift = $("#oGift"), giftBox = $("#giftFields"), gName = $("#gName"), gPhone = $("#gPhone"), gMsg = $("#gMsg"), gFrom = $("#gFrom");
    if (gift) gift.addEventListener("change", () => { giftBox.hidden = !gift.checked; if (gift.checked) gPhone.focus(); });
    /* preferred day: a small calendar (today up to two months ahead), then a time slot for that day */
    const cal = (() => {
      const grid = $("#calGrid"), monthEl = $("#calMonth"), prev = $("#calPrev"), next = $("#calNext"), slots = $("#slots"), slotDay = $("#slotDay"), hidden = $("#oDate");
      if (!grid) return {value: () => "", slot: () => "", label: () => ""};
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const last = new Date(today); last.setDate(last.getDate() + 60);
      let view = new Date(today.getFullYear(), today.getMonth(), 1), picked = null;
      const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const long = (d) => d.toLocaleDateString("en-ZA", {weekday: "long", day: "numeric", month: "long"});
      /* booked-out slots: a date maps to the slots that are taken ("all" for the whole day) and the note shown under the slots.
         The day can still be picked; taken slots are greyed out. Old dates simply stop mattering. */
      const BOOKED = {
        "2026-12-22": {slots: "all", note: "All our delivery slots for today are fully booked. The next available delivery slot will be tomorrow, 23 December 2026."},
        "2026-12-27": {slots: ["12–3pm"], note: "Today’s 12–3pm delivery slot is sold out. You can still choose 3–6pm or 6–9pm."},
      };
      const bookedNote = $("#slotNote");
      const fixSlots = () => {
        const isToday = picked && picked.getTime() === today.getTime(), hour = new Date().getHours();
        const b = picked && BOOKED[iso(picked)];
        let anyOpen = false;
        $$('input[name="slot"]', slots).forEach((r) => {
          const taken = b && (b.slots === "all" || b.slots.includes(r.value));
          const past = taken || (isToday && hour >= Number(r.dataset.start) + 1);   // a slot stays open for its first hour
          r.disabled = !!past; if (past && r.checked) r.checked = false; if (!past) anyOpen = true;
        });
        if (bookedNote) { bookedNote.textContent = b ? b.note : ""; bookedNote.hidden = !b; bookedNote.dataset.all = b && !anyOpen ? "1" : ""; }
      };
      const draw = () => {
        monthEl.textContent = view.toLocaleDateString("en-ZA", {month: "long", year: "numeric"});
        prev.disabled = view <= new Date(today.getFullYear(), today.getMonth(), 1);
        next.disabled = new Date(view.getFullYear(), view.getMonth() + 1, 1) > last;
        grid.textContent = "";
        const lead = (view.getDay() + 6) % 7;   // weeks start on Monday
        for (let i = 0; i < lead; i++) { const g = document.createElement("span"); g.className = "cal-gap"; grid.append(g); }
        const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
        for (let n = 1; n <= days; n++) {
          const d = new Date(view.getFullYear(), view.getMonth(), n);
          const b = document.createElement("button"); b.type = "button"; b.className = "cal-day"; b.textContent = n;
          b.setAttribute("aria-label", `${n} ${d.toLocaleDateString("en-GB", {month: "long"})}, ${d.toLocaleDateString("en-GB", {weekday: "long"})}`); b.dataset.iso = iso(d);   // starts with the number shown, for voice control
          if (d < today || d > last) b.disabled = true;
          if (d.getTime() === today.getTime()) b.setAttribute("aria-current", "date");
          b.setAttribute("aria-pressed", picked && d.getTime() === picked.getTime() ? "true" : "false");
          b.addEventListener("click", () => {
            picked = d; hidden.value = iso(d);
            $$(".cal-day", grid).forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
            slotDay.textContent = `Choose a time on ${long(d)}`; slots.hidden = false; fixSlots();
            const first = $('input[name="slot"]:not(:disabled)', slots); if (first && !$('input[name="slot"]:checked', slots)) first.focus({preventScroll: true});
          });
          grid.append(b);
        }
      };
      prev.addEventListener("click", () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); draw(); });
      next.addEventListener("click", () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); draw(); });
      draw();
      return {
        value: () => (picked ? iso(picked) : ""),
        slot: () => { const r = $('input[name="slot"]:checked', slots); return r ? r.value : ""; },
        label: () => (picked ? long(picked) : ""),
        focus: () => { const b = $('.cal-day[aria-pressed="true"]', grid) || $(".cal-day:not(:disabled)", grid); if (b) b.focus(); },
        focusSlot: () => { const r = $('input[name="slot"]:not(:disabled)', slots); if (r) r.focus(); },
      };
    })();
    /* checks every field, then builds the order text; returns null (and points at the problem) if something is missing */
    const say = (t) => { msg.textContent = t; };
    const collect = (payWord) => {
      say("");
      [name, surname, email, phone, addr].forEach((i) => i.removeAttribute("aria-invalid"));
      const c = count();
      if (c < MIN_CUPS) { say(`Choose at least ${MIN_CUPS} cups, mixed however you like.`); $(".cup .plus", form).focus(); return null; }
      const delivering = $("#howUber").checked;
      if (delivering && addr.value.trim().length < 6) { addr.setAttribute("aria-invalid", "true"); say("Add your delivery address."); addr.focus(); return null; }
      if (delivering && !addrSpot) { addr.setAttribute("aria-invalid", "true"); say("Choose your address from the suggestions, so we can work out the delivery fee."); addr.focus(); return null; }
      if (delivering && delState === "far") { addr.setAttribute("aria-invalid", "true"); say("This address is too far for our delivery service. Please chat with us on WhatsApp."); addr.focus(); return null; }
      if (delivering && delState === "pending") { say("One moment, we’re still working out your delivery fee."); return null; }
      if (!name.value.trim()) { name.setAttribute("aria-invalid", "true"); say("Tell us your name, so we know whose order it is."); name.focus(); return null; }
      if (!surname.value.trim()) { surname.setAttribute("aria-invalid", "true"); say("Add your surname too, so we can find your order."); surname.focus(); return null; }
      const ph = phoneOk(phone.value);
      if (!ph) { phone.setAttribute("aria-invalid", "true"); say(phone.value.trim() ? "Check your WhatsApp number. Something like 082 123 4567." : "Add your WhatsApp number, so we can confirm your order."); phone.focus(); return null; }
      const em = email.value.trim();
      if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) { email.setAttribute("aria-invalid", "true"); say("Check your email address."); email.focus(); return null; }
      let giftText = "";
      if (gift && gift.checked) {
        [gName, gPhone, gFrom].forEach((i) => i.removeAttribute("aria-invalid"));
        const gp = phoneOk(gPhone.value);
        if (!gp) { gPhone.setAttribute("aria-invalid", "true"); say("Add the recipient’s contact number, like 082 123 4567."); gPhone.focus(); return null; }
        if (!gName.value.trim()) { gName.setAttribute("aria-invalid", "true"); say("Add who the gift tag is to."); gName.focus(); return null; }
        if (!gFrom.value.trim()) { gFrom.setAttribute("aria-invalid", "true"); say("Add who the gift tag is from."); gFrom.focus(); return null; }
        /* the gift tag lines, in the order they go on the tag (the order email shows them in bold) */
        giftText = `\n\nRecipient mobile: ${gp}\nGift tag\nTo: ${gName.value.trim()}${gMsg.value.trim() ? "\nMessage: " + gMsg.value.trim() : ""}\nFrom: ${gFrom.value.trim()}`;
      }
      if (!cal.value()) { say("Choose your preferred date on the calendar."); cal.focus(); return null; }
      if (!cal.slot()) { say($("#slotNote") && $("#slotNote").dataset.all ? "That day is fully booked for delivery. Please choose another date." : "Choose a preferred time on that day."); cal.focusSlot(); return null; }
      const how = $('input[name="how"]:checked', form).value, when = `${cal.label()}, ${cal.slot()}`;
      const chosen = rows.filter((r) => cups[r.dataset.id]);
      const items = Object.fromEntries(chosen.map((r) => [r.dataset.name, cups[r.dataset.id]]));
      const body = (no) => `FIORI DIRECT ORDER\nOrder: ${no}\n\n${chosen.map((r) => `• ${cups[r.dataset.id]} x ${r.dataset.name}`).join("\n")}\n\n${how}\nPreferred date and time: ${when}\nPayment: ${payWord}${voucher ? `\nVoucher: ${voucher} (covers ${VOUCHER_CUPS} cups${delivering ? " and delivery" : ""})` : ""}\nName: ${fullName()}${delivering ? "\nAddress: " + addr.value.trim() + (addrSpot ? `\nMap: https://maps.google.com/?q=${addrSpot.lat.toFixed(6)},${addrSpot.lng.toFixed(6)}` : "") : ""}\nWhatsApp: ${ph}${em ? "\nEmail: " + em : ""}${note.value.trim() ? "\nNotes: " + note.value.trim() : ""}${delivering ? (delState === "ok" ? (delFee ? `\nDelivery: ${money(delFee)} (more than 15 km). Book an Uber Courier.` : "\nDelivery: free (within 15 km). Book an Uber Courier.") : "\nDelivery: fee worked out at checkout. Book an Uber Courier.") : ""}${giftText}\n\nTotal: ${money(grand(c))}`;
      const delivery = delivering && addrSpot ? {address: addr.value.trim(), lat: addrSpot.lat, lng: addrSpot.lng} : null;
      const first = name.value.trim().split(/\s+/)[0];
      /* the customer's confirmation on WhatsApp, in Fiori's own WhatsApp Business format (*bold* is WhatsApp's bold) */
      const dayLine = (() => { const v = cal.value(); if (!v) return ""; const d = new Date(v + "T12:00:00");
        return `${d.toLocaleDateString("en-GB", {weekday: "long"})}, ${d.getDate()} ${d.toLocaleDateString("en-GB", {month: "long"})} ${d.getFullYear()}`; })();
      const product = (r) => { const n = r.dataset.name.replace(/\*/g, "").trim(); return /sorbet$/i.test(n) ? n : `${n} Gelato`; };
      const confirm = (no, payLines) => [
        `Aslm, ${first}.`, `Shukran for your Fiori order ${no}.`, "",
        ...chosen.map((r) => `• ${cups[r.dataset.id]} x ${product(r)}`), "",
        ...(delivering ? ["*Delivery address:*", `${addr.value.trim()}.`] : []), "",
        "*Preferred date and time:*", `${dayLine}.`, `${cal.slot()}.`, "",
        ...(voucher && grand(c) === 0 ? [`*Paid with Voucher ${voucher}*`]   // the voucher covered everything
          : voucher ? [`*Total: ${money(grand(c))}*`, `*Payment complete (Card payment + Voucher ${voucher})*`]
          : [`*${delivering && delFee ? "Total (with delivery)" : "Total"}: ${money(grand(c))}*`, ...(payLines ? [`*${payLines}*`] : [])]), "",
        "Shukran", "-Fiori Gelato 🔹"].join("\n");
      /* the customer's own WhatsApp to us after paying by card (the "WhatsApp us" button on the thank-you message) */
      const chat = (no, payLine) => [
        "Hi, Fiori 🔹", "I’d like to chat about this order.", "",
        "FIORI DIRECT ORDER", `Order: ${no}`, "",
        ...chosen.map((r) => `• ${cups[r.dataset.id]} x ${r.dataset.name}`), "",
        `- Preferred date: ${dayLine}.`, `- Preferred time: ${cal.slot()}`, "",
        `- Name: ${fullName()}`,
        ...(delivering ? [`- Address: ${addr.value.trim()}.`, ...(addrSpot ? [`- Map: https://maps.google.com/?q=${addrSpot.lat.toFixed(6)},${addrSpot.lng.toFixed(6)}`] : [])] : []),
        `- WhatsApp: ${ph}`, ...(em ? [`- Email: ${em}`] : []),
        ...(note.value.trim() ? [`- Notes: ${note.value.trim()}`] : []),
        ...(gift && gift.checked ? [`- Gift for: ${gName.value.trim()}${phoneOk(gPhone.value) ? ` (${phoneOk(gPhone.value)})` : ""}, from ${gFrom.value.trim()}`] : []),
        ...(delivering && delFee ? [`- Delivery: ${money(delFee)}`] : delivering && delState === "ok" ? ["- Delivery: free"] : []), "",
        ...(voucher ? [`- Voucher: ${voucher} (${VOUCHER_CUPS} cups${delivering ? " and delivery" : ""})`] : []),
        `- Total: ${money(grand(c))}`, `- Payment: ${payLine}`, "",
        delivering ? "- Delivery" : "- Collection"].join("\n");
      return {c, items, body, confirm, chat, em, ph, first, surname: surname.value.trim(), delivery, total: grand(c)};
    };
    const waTo = (ph, text) => `https://wa.me/${String(ph).replace(/\D/g, "")}?text=` + encodeURIComponent(text);
    const api = (path, data) => fetch(CHECKOUT_URL.replace(/\/$/, "") + path, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data), signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined})
      .then((r) => r.json().then((j) => { if (!r.ok) { const e = new Error(j.error || "failed"); e.data = j; throw e; } return j; }));
    const live = CONTACT.liveHosts.includes(location.hostname);
    const tell = (data) => { if (live) fetch(CONTACT.endpoint, {method: "POST", headers: {"Content-Type": "application/json", Accept: "application/json"}, body: JSON.stringify({_captcha: "false", _template: "table", ...data})}).catch(() => {}); };

    /* voucher: the checkout service checks the code (it is only used up once the order goes through) */
    const vIn = $("#oVoucher"), vBtn = $("#vApply"), vMsg = $("#vMsg");
    const vClear = () => { voucher = null; vIn.readOnly = false; vBtn.textContent = "Apply"; render(); };
    if (vIn && vBtn) {
      vBtn.addEventListener("click", () => {
        if (voucher) { vClear(); vIn.value = ""; vMsg.textContent = ""; vIn.focus(); return; }
        const code = vIn.value.trim().toUpperCase().replace(/\s+/g, "");
        vIn.removeAttribute("aria-invalid");
        if (!code) { vMsg.textContent = "Type your voucher code first."; vIn.focus(); return; }
        if (!live) { vMsg.textContent = "This is the preview, so vouchers can’t be checked here. They work on fiori-gelato.co.za."; return; }
        vBtn.disabled = true; vMsg.textContent = "Checking your voucher…";
        api("/voucher", {code}).then((j) => {
          VOUCHER_CUPS = Number(j && j.cups) >= 1 ? Number(j.cups) : 4; voucher = code; vIn.value = code; vIn.readOnly = true; vBtn.textContent = "Remove";
          const del = $("#howUber"); if (del && !del.checked) { del.checked = true; del.dispatchEvent(new Event("change", {bubbles: true})); }
          render();
        }).catch((err) => {
          vIn.setAttribute("aria-invalid", "true");
          vMsg.textContent = err.message && err.message !== "failed" && !(err instanceof TypeError) ? err.message : "We couldn’t check that voucher just now. Please try again, or WhatsApp us.";
        }).then(() => { vBtn.disabled = false; });
      });
      vIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); vBtn.click(); } });
    }

    /* card: straight to Yoco's secure page (or, when a voucher covers everything, straight to the confirmation) */
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const free = Boolean(voucher) && count() >= MIN_CUPS && grand(count()) === 0;
      const o = collect(free ? "Voucher (nothing to pay)" : "Card (Yoco)"); if (!o) return;
      const payDone = free ? "Paid with voucher" : "Payment complete", chatPay = free ? "Voucher (nothing to pay)" : "Paid by card (Yoco)";
      if (!live) { say(free ? "This is the preview, so voucher orders can’t be placed here. They work on fiori-gelato.co.za." : "This is the preview, so Pay can’t open Yoco from here. On fiori-gelato.co.za it takes you to Yoco’s secure payment page."); return; }
      send.disabled = true; send.textContent = free ? "Placing your order" : "Opening secure checkout";
      api("/checkout", {items: o.items, returnTo: location.href, name: fullName(), delivery: o.delivery, voucher: voucher || undefined,
        /* the full order for our email (sent by the checkout service once Yoco confirms the payment); {ORDER} becomes the order number */
        order: {text: o.body("{ORDER}").replace("Payment: Card (Yoco)", "Payment: Paid by card (Yoco)"), confirm: o.confirm("{ORDER}", payDone), name: fullName(), phone: o.ph, email: o.em, how: o.delivery ? "Delivery" : "Collection"}})
        .then((j) => {
          if (j.free) {   // the voucher covered everything: no payment page, the order is already in
            showConfirmed({orderNo: j.orderNo, text: o.body(j.orderNo), chat: o.chat(j.orderNo, chatPay), confirm: o.confirm(j.orderNo, payDone), name: fullName()}, j.orderNo);
            vClear(); vIn.value = ""; vMsg.textContent = "";
            return;
          }
          if (!j.redirectUrl) throw new Error("failed");
          try { localStorage.setItem("fiori-pending", JSON.stringify({orderNo: j.orderNo, checkoutId: j.checkoutId, text: o.body(j.orderNo), chat: o.chat(j.orderNo, chatPay), confirm: o.confirm(j.orderNo, payDone), name: fullName(), wa: waTo(o.ph, o.confirm(j.orderNo, payDone))})); } catch (_) {}
          if (window.self !== window.top) window.open(j.redirectUrl, "_blank"); else location.assign(j.redirectUrl);
        })
        .catch((err) => {
          if (err.data && err.data.soldOut) { markOut(err.data.soldOut); render(); }
          if (err.data && err.data.voucherBad) { vClear(); vIn.setAttribute("aria-invalid", "true"); vMsg.textContent = err.message; }
          say(!live && err instanceof TypeError ? "Preview only: card payments open on the live site." : (err.message && err.message !== "failed" ? err.message : "We couldn’t open the payment page. Please try again, or WhatsApp us."));
        })
        .then(() => { send.disabled = false; syncSend(); });
    });

  })();

  /* ---------- contact ---------- */
  (() => {
    const form = $("#contactForm"); if (!form) return;
    const name = $("#cName"), email = $("#cEmail"), phone = $("#cPhone"), text = $("#cText"), honey = $("#cHoney");
    const out = $("#cOut"), send = $("#cSend"), thanks = $("#cThanks");
    const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
    const bad = (input, words) => { input.setAttribute("aria-invalid", "true"); out.textContent = words; input.focus(); };
    const done = (first, preview) => {
      $("#cWrap").hidden = true;
      $("#cThanksText").textContent = `Thank you${first ? ", " + first : ""}. We’ll be in touch soon.`;
      $("#cPreview").hidden = !preview;
      thanks.hidden = false; thanks.focus({preventScroll: true});
      thanks.scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "center"}); buzz(30);
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); out.textContent = "";
      [name, email, phone, text].forEach((i) => i.removeAttribute("aria-invalid"));
      const n = name.value.trim(), em = email.value.trim(), raw = phone.value.trim(), m = text.value.trim();
      if (!n) return bad(name, "Tell us your name.");
      if (!em && !raw) { phone.setAttribute("aria-invalid", "true"); return bad(email, "Add an email or a mobile number, so we can reply."); }
      if (em && !emailOk(em)) return bad(email, "Check your email address.");
      const ph = raw ? phoneOk(raw) : "";
      if (raw && !ph) return bad(phone, "Check your number. Something like 082 123 4567.");
      if (!m) return bad(text, "Write us a message.");
      if (honey.value) return;                    // only a bot fills the hidden field
      const first = n.split(/\s+/)[0];
      if (!CONTACT.liveHosts.includes(location.hostname)) { done(first, true); return; }
      const data = {name: n, message: m, _subject: `Website message from ${n}`, _template: "table", _captcha: "false"};
      if (em) data.email = em;
      if (ph) data.mobile = ph;
      send.disabled = true; send.textContent = "Sending";
      try {
        const r = await fetch(CONTACT.endpoint, {method: "POST", headers: {"Content-Type": "application/json", Accept: "application/json"}, body: JSON.stringify(data)});
        const j = await r.json().catch(() => ({}));
        if (!r.ok || String(j.success) !== "true") throw new Error("not sent");
        done(first, false);
      } catch (_) {
        out.textContent = "That didn’t send. Please email us at cpt@fiori-gelato.co.za instead.";
      } finally { send.disabled = false; send.textContent = "Send message"; }
    });
  })();

  /* ---------- flavour feedback: its own page; rows go to the "Flavour reviews" sheet tab ---------- */
  (() => {
    const form = $("#fbForm"); if (!form) return;
    const text = $("#fbText"), idea = $("#fbIdea"), name = $("#fbName"), contact = $("#fbContact"), honey = $("#fbHoney");
    const out = $("#fbOut"), send = $("#fbSend"), thanks = $("#fbThanks");
    const done = (preview) => {
      form.hidden = true;
      thanks.textContent = "Thank you. It helps us make the next batch better." + (preview ? " This is the preview, so nothing was sent." : "");
      thanks.hidden = false; thanks.focus({preventScroll: true}); buzz(20);
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); out.textContent = "";
      [text, idea].forEach((i) => i.removeAttribute("aria-invalid"));
      const t = text.value.trim(), d = idea.value.trim(), n = name.value.trim(), c = contact.value.trim();
      const tried = $$('input[name="tried"]:checked', form).map((i) => i.value);
      if (!t && !d) {
        text.setAttribute("aria-invalid", "true"); idea.setAttribute("aria-invalid", "true");
        out.textContent = "Share your thoughts, or a flavour you’d love to experience."; text.focus(); return;
      }
      if (honey.value) return;                    // only a bot fills the hidden field
      if (!CONTACT.liveHosts.includes(location.hostname)) { done(true); return; }
      send.disabled = true; send.textContent = "Sending";
      try {
        if (FEEDBACK_SHEET_URL) {
          const row = new URLSearchParams({name: n, contact: c, tried: tried.join(", "), feedback: t, idea: d});
          await fetch(FEEDBACK_SHEET_URL, {method: "POST", mode: "no-cors", body: row});   // Apps Script answers with a redirect we can't read; the row still lands
        } else {
          const data = {_subject: "Flavour feedback", _template: "table", _captcha: "false", name: n || "Not given", tried: tried.length ? tried.join(", ") : "Not said"};
          if (t) data.feedback = t; if (d) data.flavour_idea = d; if (c) data.contact = c;
          const r = await fetch(CONTACT.endpoint, {method: "POST", headers: {"Content-Type": "application/json", Accept: "application/json"}, body: JSON.stringify(data)});
          const j = await r.json().catch(() => ({}));
          if (!r.ok || String(j.success) !== "true") throw new Error("not sent");
        }
        done(false);
      } catch (_) {
        out.textContent = "That didn’t send. Please email us at cpt@fiori-gelato.co.za instead.";
      } finally { send.disabled = false; send.textContent = "Send feedback"; }
    });
  })();
}
