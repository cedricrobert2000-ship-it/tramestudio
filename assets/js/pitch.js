/* ==========================================================================
   TRAME STUDIO — page pitch (présentation en diapositives)
   Défilement diapo par diapo, flèches du clavier, mode plein écran,
   vidéos lancées uniquement sur la diapo visible.
   ========================================================================== */
(() => {
  "use strict";
  const D = window.TRAME || {};
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeVideo = (v = "") => (/^videos\/[\w\-/]+\.(mp4|webm)$/i.test(v) && !v.includes("..") ? v : "");
  const safeUrl = (u = "") => (/^https:\/\/(www\.)?(instagram\.com|tiktok\.com|facebook\.com|youtube\.com)\//i.test(u) ? u : "");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const saveData = navigator.connection && navigator.connection.saveData;

  const deck = $("#deck");
  const slides = $$(".slide", deck);
  const pad = (n) => String(n).padStart(2, "0");

  /* ---------- Chiffres et liens du créateur (data.js → pitch) ---------- */
  const P = D.pitch || {};
  const statsEl = $("#pitch-stats");
  const fmt = (n, ref) => {
    // même unité que la valeur affichée (K ou M), virgule à la française
    const unit = /M/i.test(ref) ? 1e6 : /K/i.test(ref) ? 1e3 : 1;
    const dec = /,/.test(ref) ? 1 : 0;
    return (n / unit).toFixed(dec).replace(".", ",") + (unit === 1e6 ? "M" : unit === 1e3 ? "K" : "");
  };
  const icons = {
    Instagram: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r="1" class="f"/></svg>',
    TikTok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3c.6 2.6 2.4 4.3 5 4.6"/></svg>',
  };
  if (statsEl && P.platforms) {
    const subs = P.platforms.map((p) => (p.metrics[0] || {}).n || 0);
    const sum = subs.reduce((a, b) => a + b, 0) || 1;
    statsEl.innerHTML = `
      <div class="pdash__cards">${P.platforms.map((p) => `
        <a class="pdash__card" href="${esc(safeUrl(p.url) || "#")}" target="_blank" rel="noopener noreferrer">
          <span class="pdash__top"><span class="pdash__ico">${icons[p.name] || ""}</span><span><b>${esc(p.name)}</b><small>${esc(p.handle)}</small></span><i aria-hidden="true">↗</i></span>
          <span class="pdash__metrics">${p.metrics.map((m) => `<span class="pdash__m"><strong data-count="${Number(m.n) || 0}" data-ref="${esc(m.value)}">${esc(m.value)}</strong><small>${esc(m.label)}</small></span>`).join("")}</span>
        </a>`).join("")}
      </div>
      <div class="pdash__total">
        <div class="pdash__totals">
          <div><strong>${esc(P.total ? P.total.value : "")}</strong><small>${esc(P.total ? P.total.label : "")}</small></div>
          ${P.monthlyViews && P.monthlyViews.value ? `<div><strong data-count="${Number(P.monthlyViews.n) || 0}" data-ref="${esc(P.monthlyViews.value)}">${esc(P.monthlyViews.value)}</strong><small>${esc(P.monthlyViews.label)}</small></div>` : ""}
        </div>
        <div class="pdash__split" aria-hidden="true">${P.platforms.map((p, k) => `<i data-w="${((subs[k] / sum) * 100).toFixed(1)}"></i>`).join("")}</div>
        <div class="pdash__legend">${P.platforms.map((p, k) => `<span><i></i>${esc(p.name)} ${Math.round((subs[k] / sum) * 100)} %</span>`).join("")}</div>
      </div>
      ${P.avgViews ? `<p class="pdash__views"><strong>${esc(P.avgViews)}</strong> vues moyennes par reel</p>` : ""}`;
    // largeurs posées via le DOM (les attributs style sont bloqués par la politique de sécurité)
    $$(".pdash__split i", statsEl).forEach((el) => el.style.setProperty("--w", `${el.dataset.w}%`));
  }
  // compteurs qui montent quand la diapo du créateur s'affiche
  const runCounters = (slide) => {
    $$("[data-count]", slide).forEach((el) => {
      if (el.dataset.done || reduced) return;
      el.dataset.done = "1";
      const target = Number(el.dataset.count), ref = el.dataset.ref, t0 = performance.now(), dur = 1600;
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4);
        el.textContent = p < 1 ? fmt(target * e, ref) : ref;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  };
  // contact du studio
  $$("[data-mailto]").forEach((a) => { if (D.email) a.href = `mailto:${D.email}?subject=${encodeURIComponent("Campagne avec Yahya")}`; });
  $$("[data-insta]").forEach((a) => { if (D.instagram) a.href = `https://www.instagram.com/${encodeURIComponent(D.instagram)}/`; });

  /* ---------- Points de navigation, compteur, progression ---------- */
  const dots = $(".pdots");
  dots.innerHTML = slides.map((s, i) => `<button type="button" aria-label="${pad(i + 1)} · ${esc(s.dataset.title || "")}"><span>${esc(s.dataset.title || "")}</span></button>`).join("");
  const dotBtns = $$("button", dots);
  $("[data-total]").textContent = pad(slides.length);
  let cur = 0;
  const goTo = (i) => {
    const n = Math.max(0, Math.min(slides.length - 1, i));
    deck.scrollTo({ left: slides[n].offsetLeft, behavior: reduced ? "auto" : "smooth" });
  };
  dotBtns.forEach((b, i) => b.addEventListener("click", () => goTo(i)));
  $("[data-prev]").addEventListener("click", () => goTo(cur - 1));
  $("[data-next]").addEventListener("click", () => goTo(cur + 1));

  /* ---------- Vidéos : chargées et lues seulement sur la diapo active ---------- */
  const playSlide = (slide, on) => {
    $$("video[data-src]", slide).forEach((v) => {
      if (on) {
        if (reduced || saveData) return;
        if (!v.src) { const src = safeVideo(v.dataset.src); if (!src) return; v.muted = true; v.src = src; }
        v.play().catch(() => {});
      } else if (v.src) v.pause();
    });
  };

  const setActive = (i) => {
    if (i === cur && slides[i].classList.contains("is-in")) return;
    cur = i;
    slides.forEach((s, k) => { s.classList.toggle("is-active", k === i); playSlide(s, k === i); });
    slides[i].classList.add("is-in");
    runCounters(slides[i]);
    dotBtns.forEach((b, k) => b.classList.toggle("is-on", k === i));
    $("[data-cur]").textContent = pad(i + 1);
    $("[data-progress]").style.transform = `scaleX(${(i + 1) / slides.length})`;
    $("[data-prev]").disabled = i === 0;
    $("[data-next]").disabled = i === slides.length - 1;
  };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) setActive(slides.indexOf(e.target)); });
  }, { root: deck, threshold: 0.6 });
  slides.forEach((s) => io.observe(s));
  setActive(0);

  /* ---------- Molette / trackpad vertical → diapo suivante (défilement horizontal) ---------- */
  let lock = 0;
  deck.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;           // geste horizontal : défilement natif
    const s = slides[cur];
    const down = e.deltaY > 0;
    // diapo plus haute que l'écran (mobile, petits écrans) : on la laisse défiler d'abord
    const canScroll = down ? s.scrollTop + s.clientHeight < s.scrollHeight - 2 : s.scrollTop > 2;
    if (innerWidth < 768 && s.scrollHeight > s.clientHeight + 2 && canScroll) return;   // mobile uniquement
    e.preventDefault();
    const now = Date.now();
    if (now < lock || Math.abs(e.deltaY) < 4) return;
    lock = now + 750;
    goTo(cur + (down ? 1 : -1));
  }, { passive: false });

  /* ---------- Clavier : flèches, espace, Page suivante, Début / Fin ---------- */
  addEventListener("keydown", (e) => {
    if (!$(".pplayer").hidden) { if (e.key === "Escape") closePlayer(); return; }
    if (e.target.closest("input, textarea, select")) return;
    const next = ["ArrowDown", "ArrowRight", "PageDown", " "].includes(e.key);
    const prev = ["ArrowUp", "ArrowLeft", "PageUp"].includes(e.key);
    if (next || prev) { e.preventDefault(); goTo(cur + (next ? 1 : -1)); }
    if (e.key === "Home") { e.preventDefault(); goTo(0); }
    if (e.key === "End") { e.preventDefault(); goTo(slides.length - 1); }
  });

  /* ---------- Mode présentation (plein écran) ---------- */
  const fsBtn = $("[data-fullscreen]");
  if (!document.documentElement.requestFullscreen) fsBtn.hidden = true;
  fsBtn.addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  });
  document.addEventListener("fullscreenchange", () => { fsBtn.textContent = document.fullscreenElement ? "Quitter" : "Présenter"; });

  /* ---------- Timecode de la couverture (24 images / seconde) ---------- */
  const tc = $("[data-tc]");
  if (tc && !reduced) {
    const t0 = performance.now();
    const tick = (now) => {
      if (cur === 0) {
        const t = (now - t0) / 1000, f = Math.floor((t % 1) * 24), s = Math.floor(t) % 60, m = Math.floor(t / 60) % 60;
        tc.textContent = `00:${pad(m)}:${pad(s)}:${pad(f)}`;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ---------- Lecteur des films (avec le son) ---------- */
  const player = $(".pplayer"), pv = $("video", player);
  let lastFocus = null;
  const closePlayer = () => {
    pv.pause(); pv.removeAttribute("src"); pv.load();
    player.hidden = true; document.body.classList.remove("is-playing");
    if (lastFocus) lastFocus.focus();
  };
  $$(".preel, .pstory").forEach((b) => b.addEventListener("click", () => {
    const src = safeVideo(b.dataset.full);
    if (!src) return;
    lastFocus = b;
    $$("video", deck).forEach((v) => v.pause());
    pv.src = src; player.hidden = false; document.body.classList.add("is-playing");
    pv.play().catch(() => {});
    $(".pplayer__close").focus();
  }));
  $(".pplayer__close").addEventListener("click", () => { closePlayer(); playSlide(slides[cur], true); });
  player.addEventListener("click", (e) => { if (e.target === player) { closePlayer(); playSlide(slides[cur], true); } });
})();
