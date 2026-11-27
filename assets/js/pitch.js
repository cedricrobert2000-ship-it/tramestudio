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
  if (statsEl && P.stats) {
    statsEl.innerHTML = P.stats.filter((s) => s.value).map((s) => `<div class="pstat"><strong>${esc(s.value)}</strong><span>${esc(s.label)}</span></div>`).join("");
  }
  const linksEl = $("#pitch-links");
  if (linksEl && P.links) {
    linksEl.innerHTML = P.links.filter((l) => safeUrl(l.url)).map((l) => `<a class="pchip" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">${esc(l.label)} ↗</a>`).join("");
  }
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
    if (s.scrollHeight > s.clientHeight + 2 && canScroll) return;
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
  $$(".preel").forEach((b) => b.addEventListener("click", () => {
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
