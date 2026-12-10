{
  "use strict";
  /* ---------- fill these in when they're ready ---------- */
  const CHECKOUT_URL = "https://fiori-checkout.cpt-489.workers.dev";   // the Cloudflare checkout service, e.g. https://fiori-checkout.<name>.workers.dev, once it is set up
  /* flavour reviews land in the "Flavour reviews" tab of the Responses sheet in the Fiori Drive, through a small Google Apps Script web app.
     Paste its /exec address here once it's deployed; until then, feedback is emailed to us instead. */
  const FEEDBACK_SHEET_URL = "";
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

  /* ---------- home: the four photos slide sideways as you scroll down. The scroll length is set in CSS (svh, so phones don't jump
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
    /* sideways by hand too: a horizontal swipe, drag or trackpad swipe moves the page the same amount, so the photos follow the
       finger 1:1 and scrolling down still works. One page pixel is one track pixel. On release it carries on and settles on a photo. */
    const pin = $(".mk-pin", sec);
    const inRange = (y) => y >= top - 2 && y <= top + dist + 2;
    const clampY = (y) => Math.min(top + dist, Math.max(top, y));
    pin.addEventListener("wheel", (e) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || !inRange(scrollY)) return;
      e.preventDefault(); scrollTo({top: clampY(scrollY + e.deltaX), behavior: "instant"});
    }, {passive: false});
    let drag = null;
    pin.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !inRange(scrollY)) return;
      drag = {id: e.pointerId, x: e.clientX, y: e.clientY, y0: scrollY, on: false, hist: [[e.timeStamp, e.clientX]]};
    });
    pin.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.on) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) > Math.abs(dx)) { drag = null; return; }   // a vertical move: leave it to the page
        drag.on = true; pin.setPointerCapture(e.pointerId); pin.classList.add("is-dragging"); drag.x = e.clientX; return;
      }
      drag.hist.push([e.timeStamp, e.clientX]); if (drag.hist.length > 6) drag.hist.shift();
      scrollTo({top: clampY(drag.y0 - (e.clientX - drag.x)), behavior: "instant"});
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null; pin.classList.remove("is-dragging");
      if (!d.on) return;
      const [t0, x0] = d.hist[0], [t1, x1] = d.hist[d.hist.length - 1], v = t1 > t0 ? (x1 - x0) / (t1 - t0) * 1000 : 0;   // px per second
      const step = track.children.length > 1 ? track.children[1].offsetLeft - track.children[0].offsetLeft : innerWidth;
      const projected = scrollY - top - v * 0.998 / (1 - 0.998) / 1000;          // where the flick was heading
      const settle = Math.min(dist, Math.max(0, Math.round(projected / step) * step));
      scrollTo({top: top + settle, behavior: "smooth"});
    };
    pin.addEventListener("pointerup", end); pin.addEventListener("pointercancel", end);
    pin.addEventListener("dragstart", (e) => e.preventDefault());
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
    /* delivery: a flat fee by zone, from the straight-line distance between our Bergvliet kitchen and the chosen address.
       Fiori books the Uber Courier itself. Keep ZONES in step with the checkout service (checkout-service/worker.js), which charges it. */
    const KITCHEN = {lat: -34.0486091, lng: 18.4470313};
    const ZONES = [[4, 45], [8, 85], [12, 95], [24, 185], [35, 270]];   // up to km, fee in rand; we deliver up to 35 km, further is too far (collection, or chat to us on WhatsApp)
    const kmFromKitchen = (lat, lng) => {
      const r = Math.PI / 180, dLat = (lat - KITCHEN.lat) * r, dLng = (lng - KITCHEN.lng) * r;
      const x = Math.sin(dLat / 2) ** 2 + Math.cos(KITCHEN.lat * r) * Math.cos(lat * r) * Math.sin(dLng / 2) ** 2;
      return 2 * 6371 * Math.asin(Math.sqrt(x));
    };
    let delFee = 0, delState = "none", delZone = 0, delKm = 0;   // state: none | ok | unpriced
    const isDelivery = () => { const u = $("#howUber"); return Boolean(u && u.checked); };
    const money = (r) => "R" + Math.round(r).toLocaleString("en-ZA");
    const grand = (c) => c * PRICE + (isDelivery() ? delFee : 0);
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
    const syncSend = () => { send.textContent = count() >= MIN_CUPS ? `Pay ${money(grand(count()))}` : "Pay"; };
    const render = (changed) => {
      rows.forEach((r) => {
        const n = cups[r.dataset.id] || 0, out = $("output", r);
        $(".minus", r).disabled = n === 0;
        if (out.textContent !== String(n)) { out.textContent = n; if (r.dataset.id === changed && !reduce) { out.classList.remove("pop"); void out.offsetWidth; out.classList.add("pop"); } }
      });
      const c = count();
      total.textContent = c ? `${c} ${c === 1 ? "cup" : "cups"}, ${rand(c)}${isDelivery() && delFee ? ` + delivery ${money(delFee)}` : ""}` : "No cups yet";
      hint.textContent = c >= MIN_CUPS ? "your flavours, your mix." : "";
      try { localStorage.setItem("fiori-cups", JSON.stringify(cups)); } catch (_) {}
      if (cartTotal) { cartTotal.textContent = total.textContent; syncCart(); }
      syncSend();
    };
    form.addEventListener("click", (e) => {
      const b = e.target.closest(".stepper button"); if (!b || b.disabled) return;
      const id = b.closest(".cup").dataset.id;
      if (b.classList.contains("plus") && (cups[id] || 0) >= MAX_EACH) { openBig(b, b.closest(".cup").dataset.name); return; }
      const n = Math.max(0, Math.min(MAX_EACH, (cups[id] || 0) + (b.classList.contains("minus") ? -1 : 1)));
      if (n) cups[id] = n; else delete cups[id];
      render(id); buzz(10);
    });
    render();
    /* back from Yoco: confirm the payment with the checkout service, then thank them */
    (() => {
      const q = new URLSearchParams(location.search), paidNo = q.get("paid"), badNo = q.get("cancelled") || q.get("failed");
      let pending = null; try { pending = JSON.parse(localStorage.getItem("fiori-pending") || "null"); } catch (_) {}
      if (badNo) { msg.textContent = "Your payment didn’t go through, so nothing was charged. Your cups are still here when you’re ready."; return; }
      if (!paidNo || !pending || pending.orderNo !== paidNo || !CHECKOUT_URL) return;
      const band = $("#paidBand"), title = $("#paidTitle"), text = $("#paidText");
      band.hidden = false; title.textContent = "Checking your payment…"; text.textContent = `Order ${paidNo}`;
      band.scrollIntoView({block: "start"});
      let tries = 0;
      const check = () => fetch(CHECKOUT_URL.replace(/\/$/, "") + "/status?id=" + encodeURIComponent(pending.checkoutId)).then((r) => r.json()).then((j) => {
        if (j.paid) {
          const done = pending.text.replace("Payment: Card (Yoco)", "Payment: Paid by card (Yoco)");
          title.textContent = `Thank you${pending.name ? ", " + pending.name.split(/\s+/)[0] : ""}. Order ${paidNo} is paid.`;
          text.textContent = "We’ll send your order confirmation on WhatsApp shortly. Questions in the meantime? Message us.";
          $("#paidWa").href = `https://wa.me/${WA_NUMBER}?text=` + encodeURIComponent(done);
          Object.keys(cups).forEach((k) => delete cups[k]); render();
          if (CONTACT.liveHosts.includes(location.hostname) && !localStorage.getItem("fiori-sent-" + paidNo)) {
            fetch(CONTACT.endpoint, {method: "POST", headers: {"Content-Type": "application/json", Accept: "application/json"}, body: JSON.stringify({_subject: `Paid order ${paidNo}`, _template: "table", _captcha: "false", order: done, ...(pending.wa ? {"Send the customer their confirmation on WhatsApp": pending.wa} : {})})}).catch(() => {});
            try { localStorage.setItem("fiori-sent-" + paidNo, "1"); } catch (_) {}
          }
          try { localStorage.removeItem("fiori-pending"); } catch (_) {}
          band.focus({preventScroll: true}); buzz(30);
        } else if (++tries < 6) setTimeout(check, 2500);
        else { title.textContent = "We’re still confirming your payment."; text.textContent = `Please WhatsApp us your order number, ${paidNo}, and we’ll check it for you.`; }
      }).catch(() => { title.textContent = "We couldn’t confirm your payment just now."; text.textContent = `Please WhatsApp us your order number, ${paidNo}.`; });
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
    const DEL_HINT = "Choose your address from the list to see the delivery fee.";
    const priceDelivery = () => {
      if (!delNote) return;
      delFee = 0; delZone = 0; delKm = 0; delNote.classList.remove("del-note--far");
      if (!isDelivery() || !addrSpot) { delState = "none"; delNote.textContent = DEL_HINT; render(); return; }
      delKm = kmFromKitchen(addrSpot.lat, addrSpot.lng);
      const i = ZONES.findIndex(([max]) => delKm <= max);
      if (i < 0) {
        delState = "far"; delNote.classList.add("del-note--far");
        const wa = `https://wa.me/${WA_NUMBER}?text=` + encodeURIComponent(`Hi Fiori, I’d like to order but my address is outside your delivery area: ${addr.value.trim()}`);
        delNote.innerHTML = `This address is too far for our delivery. You’re welcome to place a collection order and arrange your own courier, or <a href="${wa}" target="_blank" rel="noopener">chat with us on WhatsApp</a> and we’ll help find the best way to get it delivered to you.`;
        render(); return;
      }
      delFee = ZONES[i][1]; delZone = i + 1; delState = "ok";
      delNote.textContent = `Delivery to this address: ${money(delFee)}. It’s added to your total.`;
      render();
    };
    addr.addEventListener("fiori:addr", priceDelivery);
    addr.addEventListener("input", () => { addrSpot = null; if (delState !== "none") { delFee = 0; delZone = 0; delState = "none"; delNote.classList.remove("del-note--far"); delNote.textContent = DEL_HINT; render(); } });
    $$('input[name="how"]', form).forEach((r) => r.addEventListener("change", priceDelivery));
    const gift = $("#oGift"), giftBox = $("#giftFields"), gName = $("#gName"), gPhone = $("#gPhone"), gMsg = $("#gMsg");
    if (gift) gift.addEventListener("change", () => { giftBox.hidden = !gift.checked; if (gift.checked) gName.focus(); });
    /* preferred day: a small calendar (today up to two months ahead), then a time slot for that day */
    const cal = (() => {
      const grid = $("#calGrid"), monthEl = $("#calMonth"), prev = $("#calPrev"), next = $("#calNext"), slots = $("#slots"), slotDay = $("#slotDay"), hidden = $("#oDate");
      if (!grid) return {value: () => "", slot: () => "", label: () => ""};
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const last = new Date(today); last.setDate(last.getDate() + 60);
      let view = new Date(today.getFullYear(), today.getMonth(), 1), picked = null;
      const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const long = (d) => d.toLocaleDateString("en-ZA", {weekday: "long", day: "numeric", month: "long"});
      const fixSlots = () => {
        const isToday = picked && picked.getTime() === today.getTime(), hour = new Date().getHours();
        $$('input[name="slot"]', slots).forEach((r) => {
          const past = isToday && hour >= Number(r.dataset.start) + 1;   // a slot stays open for its first hour
          r.disabled = past; if (past && r.checked) r.checked = false;
        });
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
          b.setAttribute("aria-label", long(d)); b.dataset.iso = iso(d);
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
    const say = (t) => { msg.textContent = t; if (!eftPanel.hidden) eftMsg.textContent = t; };
    const collect = (payWord) => {
      say("");
      [name, surname, email, phone, addr].forEach((i) => i.removeAttribute("aria-invalid"));
      const c = count();
      if (c < MIN_CUPS) { say(`Choose at least ${MIN_CUPS} cups, mixed however you like.`); $(".cup .plus", form).focus(); return null; }
      if (!name.value.trim()) { name.setAttribute("aria-invalid", "true"); say("Tell us your name, so we know whose order it is."); name.focus(); return null; }
      if (!surname.value.trim()) { surname.setAttribute("aria-invalid", "true"); say("Add your surname too, so we can find your order."); surname.focus(); return null; }
      const ph = phoneOk(phone.value);
      if (!ph) { phone.setAttribute("aria-invalid", "true"); say(phone.value.trim() ? "Check your WhatsApp number. Something like 082 123 4567." : "Add your WhatsApp number, so we can confirm your order."); phone.focus(); return null; }
      const em = email.value.trim();
      if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) { email.setAttribute("aria-invalid", "true"); say("Check your email address."); email.focus(); return null; }
      const delivering = $("#howUber").checked;
      if (delivering && addr.value.trim().length < 6) { addr.setAttribute("aria-invalid", "true"); say("Add your delivery address."); addr.focus(); return null; }
      if (delivering && !addrSpot) { addr.setAttribute("aria-invalid", "true"); say("Choose your address from the suggestions, so we can work out the delivery fee."); addr.focus(); return null; }
      if (delivering && delState === "far") { addr.setAttribute("aria-invalid", "true"); say("This address is too far for our delivery. Choose collection instead, or chat with us on WhatsApp."); addr.focus(); return null; }
      let giftText = "";
      if (gift && gift.checked) {
        [gName, gPhone].forEach((i) => i.removeAttribute("aria-invalid"));
        if (!gName.value.trim()) { gName.setAttribute("aria-invalid", "true"); say("Add the recipient’s name."); gName.focus(); return null; }
        const gp = phoneOk(gPhone.value);
        if (!gp) { gPhone.setAttribute("aria-invalid", "true"); say("Add the recipient’s mobile number, like 082 123 4567."); gPhone.focus(); return null; }
        giftText = `\n\nGift for: ${gName.value.trim()}\nRecipient mobile: ${gp}${gMsg.value.trim() ? "\nMessage: " + gMsg.value.trim() : ""}`;
      }
      if (!cal.value()) { say("Choose your preferred date on the calendar."); cal.focus(); return null; }
      if (!cal.slot()) { say("Choose a preferred time on that day."); cal.focusSlot(); return null; }
      const how = $('input[name="how"]:checked', form).value, when = `${cal.label()}, ${cal.slot()}`;
      const chosen = rows.filter((r) => cups[r.dataset.id]);
      const items = Object.fromEntries(chosen.map((r) => [r.dataset.name, cups[r.dataset.id]]));
      const body = (no) => `FIORI DIRECT ORDER\nOrder: ${no}\n\n${chosen.map((r) => `• ${cups[r.dataset.id]} x ${r.dataset.name}`).join("\n")}\n\n${how}\nPreferred date and time: ${when}\nPayment: ${payWord}\nName: ${fullName()}${delivering ? "\nAddress: " + addr.value.trim() + (addrSpot ? `\nMap: https://maps.google.com/?q=${addrSpot.lat.toFixed(6)},${addrSpot.lng.toFixed(6)}` : "") : ""}\nWhatsApp: ${ph}${em ? "\nEmail: " + em : ""}${note.value.trim() ? "\nNotes: " + note.value.trim() : ""}${delivering ? (delFee ? `\nDelivery: ${money(delFee)} (zone ${delZone}, ${delKm.toFixed(1)} km from the kitchen). Book an Uber Courier.` : "\nDelivery: to confirm on WhatsApp.") : ""}${giftText}\n\nTotal: ${money(grand(c))}`;
      const delivery = delivering && addrSpot ? {address: addr.value.trim(), lat: addrSpot.lat, lng: addrSpot.lng} : null;
      const first = name.value.trim().split(/\s+/)[0];
      /* the customer's confirmation on WhatsApp: what they ordered, where (our collection address, or their delivery address), when, and what they owe */
      const confirm = (no, payLines) => `Hi ${first}, thank you for your Fiori order ${no}.\n\n${chosen.map((r) => `• ${cups[r.dataset.id]} x ${r.dataset.name}`).join("\n")}\n\n${delivering ? `Delivery to: ${addr.value.trim()}${delFee ? ` (delivery ${money(delFee)})` : ""}` : `Collection from: ${PICKUP}`}\nPreferred date and time: ${when}. We’ll confirm the exact time with you here.\n\nTotal: ${money(grand(c))}${payLines ? "\n" + payLines : ""}\n\nFiori Gelato`;
      return {c, items, body, confirm, em, ph, first, surname: surname.value.trim(), delivery, total: grand(c)};
    };
    const PICKUP = "18 Midwood Avenue, Bergvliet, Cape Town";   // shared only in the customer’s WhatsApp confirmation
    const waTo = (ph, text) => `https://wa.me/${String(ph).replace(/\D/g, "")}?text=` + encodeURIComponent(text);
    const api = (path, data) => fetch(CHECKOUT_URL.replace(/\/$/, "") + path, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data), signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined})
      .then((r) => r.json().then((j) => { if (!r.ok) throw new Error(j.error || "failed"); return j; }));
    const live = CONTACT.liveHosts.includes(location.hostname);
    const tell = (data) => { if (live) fetch(CONTACT.endpoint, {method: "POST", headers: {"Content-Type": "application/json", Accept: "application/json"}, body: JSON.stringify({_captcha: "false", _template: "table", ...data})}).catch(() => {}); };

    /* card: straight to Yoco's secure page */
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const o = collect("Card (Yoco)"); if (!o) return;
      if (!live) { say("This is the preview, so Pay can’t open Yoco from here. On fiori-gelato.co.za it takes you to Yoco’s secure payment page."); return; }
      send.disabled = true; send.textContent = "Opening secure checkout";
      api("/checkout", {items: o.items, returnTo: location.href, name: fullName(), delivery: o.delivery})
        .then((j) => {
          if (!j.redirectUrl) throw new Error("failed");
          try { localStorage.setItem("fiori-pending", JSON.stringify({orderNo: j.orderNo, checkoutId: j.checkoutId, text: o.body(j.orderNo), name: fullName(), wa: waTo(o.ph, o.confirm(j.orderNo, "Paid by card. Thank you!"))})); } catch (_) {}
          if (window.self !== window.top) window.open(j.redirectUrl, "_blank"); else location.assign(j.redirectUrl);
        })
        .catch((err) => { say(!live && err instanceof TypeError ? "Preview only: card payments open on the live site." : (err.message && err.message !== "failed" ? err.message : "We couldn’t open the payment page. Please try again, or pay by EFT.")); })
        .then(() => { send.disabled = false; syncSend(); });
    });

    /* EFT: confirm the order, then show our banking details (they come from the checkout service, not this page) */
    const eftOpen = $("#eftOpen"), eftPanel = $("#eftPanel"), eftMsg = $("#eftMsg"), eftGo = $("#eftGo");
    let eftOrder = null;
    const closeEft = () => { eftPanel.hidden = true; eftOpen.hidden = false; eftOpen.setAttribute("aria-expanded", "false"); eftOpen.focus({preventScroll: true}); };
    eftOpen.addEventListener("click", () => {
      const o = collect("EFT"); if (!o) return;
      eftOrder = o;
      $("#eftSummary").textContent = o.body("given when you confirm").replace(/^FIORI DIRECT ORDER\n/, "");
      $("#eftConfirm").hidden = false; $("#eftDone").hidden = true; eftMsg.textContent = "";
      eftPanel.hidden = false; eftOpen.hidden = true; eftOpen.setAttribute("aria-expanded", "true");
      eftPanel.focus({preventScroll: true}); eftPanel.scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "start"});
    });
    $("#eftBack").addEventListener("click", closeEft);
    const SAMPLE_BANK = {bank: "FNB (First National Bank)", accountName: "", accountNumber: "•••• ••• 0452", branchCode: "250655", accountType: "Cheque / current"};
    /* the payment reference: first initial and surname, e.g. M KOLABHAI, kept within the 20 characters most banking apps allow */
    const payRef = (first, sur) => `${String(first || "").trim().charAt(0)} ${String(sur || "").trim()}`.toUpperCase().replace(/[^A-Z\- ]/g, "").replace(/\s+/g, " ").trim().slice(0, 20).trim();
    const copyBtn = (btn, value, keepSpaces) => btn.addEventListener("click", () => {
      navigator.clipboard.writeText(keepSpaces ? String(value) : String(value).replace(/\s/g, "")).then(() => { btn.textContent = "Copied"; setTimeout(() => (btn.textContent = "Copy"), 1600); }).catch(() => {});
    });
    const showBank = (no, bank, sample) => {
      const rows2 = [["Bank", bank.bank], ["Account name", bank.accountName], ["Account number", bank.accountNumber, !sample], ["Branch code", bank.branchCode], ["Account type", bank.accountType]].filter((r) => r[1]);
      const dl = $("#bank"); dl.textContent = "";
      rows2.forEach(([k, v, copy]) => {
        const wrap = document.createElement("div");
        const dt = document.createElement("dt"); dt.textContent = k;
        const dd = document.createElement("dd"); const span = document.createElement("span"); span.textContent = v; dd.append(span);
        if (copy) { const b = document.createElement("button"); b.type = "button"; b.className = "copy"; b.textContent = "Copy"; b.setAttribute("aria-label", `Copy ${k.toLowerCase()}`); copyBtn(b, v); dd.append(b); }
        wrap.append(dt, dd); dl.append(wrap);
      });
      const ref = payRef(eftOrder.first, eftOrder.surname), nb = no.replace(/-/g, "‑"), amt = money(eftOrder.total);
      $("#eftKicker").textContent = `Thank you${eftOrder.first ? ", " + eftOrder.first : ""}.`;
      $("#eftTitle").textContent = `Order ${nb} is confirmed.`;
      $("#eftAmount").textContent = amt; $("#eftAmount2").textContent = amt;
      $("#eftRef").textContent = ref; $("#eftRef2").textContent = ref;
      const rc = $("#eftRefCopy"), fresh = rc.cloneNode(true); rc.replaceWith(fresh); copyBtn(fresh, ref, true);
      $("#eftPreview").hidden = !sample;
      $("#eftConfirm").hidden = true; $("#eftDone").hidden = false;
      eftPanel.focus({preventScroll: true}); eftPanel.scrollIntoView({behavior: reduce ? "auto" : "smooth", block: "start"}); buzz(30);
    };
    eftGo.addEventListener("click", () => {
      const o = eftOrder; if (!o) return;
      eftGo.disabled = true; eftGo.textContent = "Confirming"; eftMsg.textContent = "";
      api("/eft", {items: o.items, name: fullName(), delivery: o.delivery}).then((j) => {
        if (Number.isFinite(j.total)) o.total = j.total;   // the service's own price, delivery included
        const text = o.body(j.orderNo);
        const bankLines = `Bank: ${j.bank.bank}${j.bank.accountName ? "\nAccount name: " + j.bank.accountName : ""}\nAccount number: ${j.bank.accountNumber}\nBranch code: ${j.bank.branchCode}${j.bank.accountType ? "\nAccount type: " + j.bank.accountType : ""}\nAmount: ${money(o.total)}\nReference: ${payRef(o.first, o.surname)}`;
        const waToCustomer = waTo(o.ph, o.confirm(j.orderNo, `Please pay by EFT to:\n${bankLines}\n\nSend your proof of payment here or to cpt@fiori-gelato.co.za.`));
        /* one email: the order comes to us (with a one-tap WhatsApp link to send the customer their banking details), and a copy with the details goes to the customer if they gave an email */
        tell({_subject: `EFT order ${j.orderNo} (awaiting payment)`, order: text, "Send the customer their confirmation and banking details on WhatsApp": waToCustomer,
          ...(o.em ? {email: o.em, _replyto: o.em, _autoresponse: `Thank you for your Fiori order ${j.orderNo}.\n\nPlease pay by EFT to:\n${bankLines}\n\nSend your proof of payment to cpt@fiori-gelato.co.za or on WhatsApp (061 522 6675).\n\n${text}`} : {})});
        showBank(j.orderNo, j.bank, false);
        Object.keys(cups).forEach((k) => delete cups[k]); render();
      }).catch((err) => {
        if (!live && err instanceof TypeError) {   // the Claude preview can't reach the checkout service: show the layout with sample details
          const d = new Date(), no = `FIO-${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(Math.floor(1000 + Math.random() * 9000))}`;
          showBank(no, SAMPLE_BANK, true);
          Object.keys(cups).forEach((k) => delete cups[k]); render();
        } else eftMsg.textContent = err.message && err.message !== "failed" ? err.message : "We couldn’t confirm your order just now. Please try again, or WhatsApp us.";
      }).then(() => { eftGo.disabled = false; eftGo.textContent = "Confirm order"; });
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
