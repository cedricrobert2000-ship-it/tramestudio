/* ==========================================================================
   Trame Live — page des écrans
   Flux temps réel par Server-Sent Events (reconnexion automatique),
   mode Live (dernière photo) et mode Galerie (grille + vue agrandie),
   favoris synchronisés entre tous les écrans.
   ========================================================================== */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const body = document.body;

  let photos = [];                  // la plus récente en premier
  const byId = new Map();
  let mode = "live";
  let onlyFav = false;
  let lbIndex = -1;                 // photo ouverte en vue agrandie
  let es = null;

  const previewUrl = (p) => `/p/${p.id}.jpg?v=${p.v}`;
  const thumbUrl = (p) => `/t/${p.id}.jpg?v=${p.v}`;
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtTime = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

  // mémorise le mode choisi sur cet écran
  try { const m = localStorage.getItem("tl-mode"); if (m === "grid" || m === "live") mode = m; } catch {}

  /* ---------- Compteurs et connexion ---------- */
  const updateCounts = () => {
    $("[data-count]").textContent = photos.length;
    $("[data-favcount]").textContent = photos.filter((p) => p.fav).length;
    $("[data-grid-empty]").hidden = photos.length > 0;
  };
  const setConn = (state) => {
    const el = $("[data-conn]");
    el.classList.toggle("is-ok", state === "ok");
    el.classList.toggle("is-off", state === "off");
    $("[data-conn-label]").textContent = state === "ok" ? "En direct" : state === "off" ? "Hors ligne" : "Reconnexion…";
  };

  /* ---------- Mode Live ---------- */
  let layer = "a";
  let shownId = null;
  const showLive = (p, force) => {
    if (!p) { $("[data-empty]").hidden = false; $("[data-live-fav]").hidden = true; $("[data-live-info]").textContent = ""; return; }
    $("[data-empty]").hidden = true;
    $("[data-live-fav]").hidden = false;
    syncFavButton($("[data-live-fav]"), p);
    $("[data-live-info]").textContent = `${p.name} · ${fmtTime(p.time)}`;
    if (p.id === shownId && !force) return;
    shownId = p.id;
    // fondu enchaîné : l'image suivante est chargée sur l'autre calque, puis on bascule
    const next = layer === "a" ? "b" : "a";
    const img = $(`[data-layer="${next}"]`), prev = $(`[data-layer="${layer}"]`);
    const loader = new Image();
    loader.onload = () => {
      img.src = loader.src;
      requestAnimationFrame(() => { img.classList.add("is-on"); prev.classList.remove("is-on"); });
      layer = next;
    };
    loader.src = previewUrl(p);
  };

  /* ---------- Galerie ---------- */
  const tileHtml = (p) => `
    <div class="tile${p.fav ? " is-fav" : ""}" data-id="${p.id}">
      <img src="${thumbUrl(p)}" alt="${esc(p.name)}" loading="lazy" decoding="async">
      <button type="button" class="tile__open" aria-label="Agrandir ${esc(p.name)}"></button>
      <button type="button" class="fav${p.fav ? " is-on" : ""}" data-fav="${p.id}" aria-label="Favori"><span class="heart"></span></button>
    </div>`;
  const renderGrid = () => { $("[data-grid-list]").innerHTML = photos.map(tileHtml).join(""); };
  const addTile = (p) => { $("[data-grid-list]").insertAdjacentHTML("afterbegin", tileHtml(p)); };
  const refreshTile = (p) => {
    const t = $(`.tile[data-id="${p.id}"]`);
    if (!t) return;
    t.classList.toggle("is-fav", !!p.fav);
    syncFavButton($(".fav", t), p);
    const img = $("img", t);
    if (!img.src.endsWith(thumbUrl(p))) img.src = thumbUrl(p);
  };

  /* ---------- Vue agrandie ---------- */
  const visible = () => (onlyFav ? photos.filter((p) => p.fav) : photos);
  const openLb = (id) => {
    const list = visible();
    lbIndex = list.findIndex((p) => p.id === id);
    if (lbIndex < 0) return;
    $("[data-lb]").hidden = false;
    renderLb();
  };
  const renderLb = () => {
    const list = visible();
    const p = list[lbIndex];
    if (!p) return closeLb();
    const img = $("[data-lb-img]");
    img.style.opacity = ".2";
    const l = new Image();
    l.onload = () => { img.src = l.src; img.style.opacity = "1"; img.style.transform = ""; };
    l.src = previewUrl(p);
    $("[data-lb-info]").textContent = `${p.name} · ${fmtTime(p.time)} · ${lbIndex + 1}/${list.length}`;
    syncFavButton($("[data-lb-fav]"), p);
    $("[data-lb-prev]").style.visibility = lbIndex > 0 ? "visible" : "hidden";
    $("[data-lb-next]").style.visibility = lbIndex < list.length - 1 ? "visible" : "hidden";
    // précharge les voisines
    [list[lbIndex - 1], list[lbIndex + 1]].forEach((n) => { if (n) new Image().src = previewUrl(n); });
  };
  const moveLb = (d) => { const n = lbIndex + d; if (n >= 0 && n < visible().length) { lbIndex = n; renderLb(); } };
  const closeLb = () => { $("[data-lb]").hidden = true; lbIndex = -1; };
  $("[data-lb-close]").addEventListener("click", closeLb);
  $("[data-lb-prev]").addEventListener("click", () => moveLb(-1));
  $("[data-lb-next]").addEventListener("click", () => moveLb(1));
  addEventListener("keydown", (e) => {
    if (!$("[data-lb]").hidden) {
      if (e.key === "ArrowLeft") moveLb(-1);
      else if (e.key === "ArrowRight") moveLb(1);
      else if (e.key === "Escape") closeLb();
      else if (e.key.toLowerCase() === "f" || e.key === " ") { e.preventDefault(); toggleFav(visible()[lbIndex]); }
    } else if (mode === "live" && (e.key.toLowerCase() === "f")) toggleFav(byId.get(shownId));
  });
  // balayage horizontal sur mobile / tablette
  let sx = 0, sy = 0;
  const lb = $("[data-lb]");
  lb.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  lb.addEventListener("touchmove", (e) => { const dx = e.touches[0].clientX - sx; if (Math.abs(dx) > Math.abs(e.touches[0].clientY - sy)) $("[data-lb-img]").style.transform = `translateX(${dx * 0.35}px)`; }, { passive: true });
  lb.addEventListener("touchend", (e) => {
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    $("[data-lb-img]").style.transform = "";
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) moveLb(dx < 0 ? 1 : -1);
    else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) closeLb();
  });

  /* ---------- Favoris ---------- */
  const syncFavButton = (btn, p) => { if (btn && p) { btn.classList.toggle("is-on", !!p.fav); btn.setAttribute("aria-pressed", p.fav ? "true" : "false"); } };
  const applyFav = (id, fav) => {
    const p = byId.get(id);
    if (!p) return;
    p.fav = fav;
    refreshTile(p);
    if (shownId === id) syncFavButton($("[data-live-fav]"), p);
    const list = visible();
    if (lbIndex >= 0 && list[lbIndex] && list[lbIndex].id === id) syncFavButton($("[data-lb-fav]"), p);
    updateCounts();
  };
  const toggleFav = async (p, btn) => {
    if (!p) return;
    const fav = !p.fav;
    applyFav(p.id, fav);                         // affichage immédiat
    if (btn) { btn.classList.remove("pop"); void btn.offsetWidth; btn.classList.add("pop"); }
    try {
      const r = await fetch("/api/fav", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.id, fav }) });
      if (!r.ok) throw new Error();
    } catch { applyFav(p.id, !fav); }           // échec réseau : on annule
  };
  $("[data-live-fav]").addEventListener("click", (e) => toggleFav(byId.get(shownId), e.currentTarget));
  $("[data-lb-fav]").addEventListener("click", (e) => toggleFav(visible()[lbIndex], e.currentTarget));
  $("[data-grid-list]").addEventListener("click", (e) => {
    const f = e.target.closest("[data-fav]");
    if (f) return toggleFav(byId.get(f.dataset.fav), f);
    const t = e.target.closest(".tile");
    if (t) openLb(t.dataset.id);
  });
  $("[data-filter-fav]").addEventListener("click", (e) => {
    onlyFav = !onlyFav;
    body.classList.toggle("only-fav", onlyFav);
    e.currentTarget.classList.toggle("is-on", onlyFav);
    if (mode !== "grid") setMode("grid");
  });

  /* ---------- Modes ---------- */
  const setMode = (m) => {
    mode = m;
    body.dataset.mode = m;
    $("[data-live]").hidden = m !== "live";
    $("[data-grid]").hidden = m !== "grid";
    $$("[data-mode-btn]").forEach((b) => b.classList.toggle("is-on", b.dataset.modeBtn === m));
    try { localStorage.setItem("tl-mode", m); } catch {}
    if (m === "live") showLive(photos[0], true);
  };
  $$("[data-mode-btn]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.modeBtn)));

  // plein écran (TV)
  $("[data-fullscreen]").addEventListener("click", () => {
    const d = document;
    if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else { const el = d.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen).call(el); }
  });
  if (!document.documentElement.requestFullscreen && !document.documentElement.webkitRequestFullscreen) $("[data-fullscreen]").hidden = true;

  // la barre se masque après 3 s sans mouvement en mode Live
  let idleTimer;
  const wake = () => { body.classList.remove("is-idle"); clearTimeout(idleTimer); idleTimer = setTimeout(() => body.classList.add("is-idle"), 3000); };
  ["mousemove", "touchstart", "keydown"].forEach((ev) => addEventListener(ev, wake, { passive: true }));
  wake();

  /* ---------- Données en direct ---------- */
  const setAll = (state) => {
    photos = state.photos || [];
    byId.clear();
    photos.forEach((p) => byId.set(p.id, p));
    $("[data-studio]").textContent = state.studio || "Trame";
    document.title = `${state.studio || "Trame"} · Live`;
    renderGrid();
    updateCounts();
    if (lbIndex >= 0) renderLb();
    showLive(photos[0], true);
  };
  const onAdd = (p) => {
    if (byId.has(p.id)) return onUpdate(p);
    photos.unshift(p);
    byId.set(p.id, p);
    addTile(p);
    updateCounts();
    if (mode === "live") showLive(p);
    else shownId = null;
  };
  const onUpdate = (p) => {
    const old = byId.get(p.id);
    if (!old) return onAdd(p);
    Object.assign(old, p);
    refreshTile(old);
    if (shownId === p.id) showLive(old, true);
    updateCounts();
  };
  const onRemove = ({ id }) => {
    const i = photos.findIndex((p) => p.id === id);
    if (i < 0) return;
    photos.splice(i, 1); byId.delete(id);
    const t = $(`.tile[data-id="${id}"]`); if (t) t.remove();
    updateCounts();
    if (shownId === id) { shownId = null; showLive(photos[0], true); }
  };

  const connect = () => {
    if (es) es.close();
    setConn("wait");
    es = new EventSource("/events");
    es.addEventListener("reset", (e) => { setConn("ok"); setAll(JSON.parse(e.data)); });
    es.addEventListener("add", (e) => onAdd(JSON.parse(e.data)));
    es.addEventListener("update", (e) => onUpdate(JSON.parse(e.data)));
    es.addEventListener("remove", (e) => onRemove(JSON.parse(e.data)));
    es.addEventListener("fav", (e) => { const d = JSON.parse(e.data); applyFav(d.id, d.fav); });
    es.addEventListener("ping", () => setConn("ok"));
    es.addEventListener("locked", () => { es.close(); checkAccess(); });
    es.onopen = () => setConn("ok");
    es.onerror = () => {
      setConn(navigator.onLine === false ? "off" : "wait");
      // le navigateur se reconnecte seul ; si l'accès a été refusé (PIN), on redemande le code
      if (es.readyState === EventSource.CLOSED) setTimeout(checkAccess, 2000);
    };
  };
  addEventListener("online", () => connect());
  addEventListener("offline", () => setConn("off"));
  // retour au premier plan (iPad en veille) : on resynchronise
  document.addEventListener("visibilitychange", () => { if (!document.hidden && (!es || es.readyState === EventSource.CLOSED)) checkAccess(); });

  /* ---------- Code PIN ---------- */
  const checkAccess = async () => {
    try {
      const info = await (await fetch("/api/info", { cache: "no-store" })).json();
      $("[data-studio]").textContent = info.studio || "Trame";
      if (info.ok) { $("[data-pin]").hidden = true; connect(); }
      else { $("[data-pin]").hidden = false; $("[data-pin-input]").focus(); }
    } catch {
      setConn("off");
      setTimeout(checkAccess, 3000);              // serveur injoignable : on réessaie
    }
  };
  $("[data-pin-input]").addEventListener("input", async (e) => {
    const v = e.target.value.replace(/\D/g, "").slice(0, 4);
    e.target.value = v;
    if (v.length !== 4) return;
    const r = await fetch("/api/pin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin: v }) }).catch(() => null);
    if (r && r.ok) { $("[data-pin-msg]").textContent = ""; e.target.value = ""; checkAccess(); }
    else { $("[data-pin-msg]").textContent = r && r.status === 429 ? "Trop d'essais, patientez une minute" : "Code incorrect"; e.target.value = ""; }
  });
  $("[data-pin-form]").addEventListener("submit", (e) => e.preventDefault());

  setMode(mode);
  checkAccess();
})();
