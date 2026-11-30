/* ==========================================================================
   TRAME STUDIO — page d'envoi de fichiers (privée)
   Envoi en morceaux de 50 Mo (reprise automatique en cas de coupure),
   option .zip créée dans le navigateur, liste et suppression des envois.
   ========================================================================== */
(() => {
  "use strict";
  const API = ((window.TRAME_ENVOI || {}).api || "").replace(/\/+$/, "");
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const CHUNK = 50 * 1024 * 1024;         // taille d'un morceau (identique pour tous sauf le dernier)
  const PARALLEL = 3;                     // morceaux envoyés en même temps
  const ZIP_MAX = 3.9 * 1024 ** 3;        // limite du format .zip simple
  const KEY = "trame-envoi";

  const fmtSize = (n) => {
    if (n < 1024) return `${n} o`;
    const u = ["Ko", "Mo", "Go", "To"]; let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return `${n.toFixed(n < 10 ? 1 : 0).replace(".", ",")} ${u[i]}`;
  };
  const fmtDate = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shareUrl = (id) => `${location.origin}/telecharger/?id=${encodeURIComponent(id)}`;

  if (!API) { $("[data-view=login]").hidden = true; $("[data-noapi]").hidden = false; return; }

  let token = "";
  try { token = sessionStorage.getItem(KEY) || ""; } catch {}

  const api = async (path, opts = {}) => {
    const res = await fetch(API + path, { ...opts, headers: { authorization: `Bearer ${token}`, ...(opts.body && !(opts.body instanceof Blob) ? { "content-type": "application/json" } : {}), ...(opts.headers || {}) } });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { const was = !$("[data-view=app]").hidden; logout(); throw new Error(was ? "Session expirée, reconnectez-vous." : data.error || "Mot de passe incorrect"); }
    if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
    return data;
  };

  /* ---------- Connexion ---------- */
  const show = (v) => { $("[data-view=login]").hidden = v !== "login"; $("[data-view=app]").hidden = v !== "app"; $("[data-logout]").hidden = v !== "app"; $("[data-tabs]").hidden = v !== "app"; };
  // mobile : onglets Envoyer / Historique (sur ordinateur, les deux panneaux sont côte à côte)
  const tab = (name) => {
    $$("[data-tab]").forEach((b) => b.classList.toggle("is-on", b.dataset.tab === name));
    $$("[data-pane]").forEach((p) => p.classList.toggle("is-tab", p.dataset.pane === name));
  };
  $$("[data-tab]").forEach((b) => b.addEventListener("click", () => tab(b.dataset.tab)));
  tab("new");
  const logout = () => { token = ""; try { sessionStorage.removeItem(KEY); } catch {} show("login"); };
  $("[data-logout]").addEventListener("click", logout);
  $("[data-login]").addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("[data-login-msg]");
    token = new FormData(e.target).get("password") || "";
    msg.textContent = "Connexion…";
    try {
      await api("/api/admin/transfers");
      try { sessionStorage.setItem(KEY, token); } catch {}
      msg.textContent = ""; e.target.reset(); show("app"); loadList();
    } catch (err) { msg.textContent = err.message; token = ""; }
  });

  /* ---------- Sélection des fichiers ---------- */
  let files = [];
  const form = $("[data-new]");
  const renderFiles = () => {
    $("[data-files]").innerHTML = files.map((f, i) => `<li><span>${esc(f.path)}</span><small>${fmtSize(f.file.size)}</small><button type="button" data-rm="${i}" aria-label="Retirer ${esc(f.path)}">✕</button></li>`).join("");
    const total = files.reduce((s, f) => s + f.file.size, 0);
    $("[data-total]").textContent = files.length ? `${files.length} · ${fmtSize(total)}` : "";
    const zip = form.elements.zip;
    zip.disabled = files.length < 2 || total > ZIP_MAX;
    if (zip.disabled) zip.checked = false; else if (!zip.dataset.touched) zip.checked = true;
    $("[data-send]").disabled = !files.length;
  };
  const addFiles = (list) => {
    for (const file of list) {
      const path = file.webkitRelativePath || file.relPath || file.name;
      if (!files.some((f) => f.path === path && f.file.size === file.size)) files.push({ file, path });
    }
    renderFiles();
  };
  form.elements.zip.addEventListener("change", (e) => (e.target.dataset.touched = "1"));
  $("[data-files]").addEventListener("click", (e) => { const b = e.target.closest("[data-rm]"); if (b) { files.splice(Number(b.dataset.rm), 1); renderFiles(); } });
  $("[data-pick]").addEventListener("click", (e) => { e.stopPropagation(); $("[data-input]").click(); });
  $("[data-pick-dir]").addEventListener("click", (e) => { e.stopPropagation(); $("[data-input-dir]").click(); });
  const drop = $("[data-drop]");
  drop.addEventListener("click", () => $("[data-input]").click());
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("[data-input]").click(); } });
  $$("[data-input], [data-input-dir]").forEach((inp) => inp.addEventListener("change", () => { addFiles(inp.files); inp.value = ""; }));
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("is-over"); }));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("is-over")));
  // dossiers glissés : on parcourt leur contenu
  const walk = (entry, prefix = "") => new Promise((resolve) => {
    if (entry.isFile) entry.file((f) => { f.relPath = prefix + f.name; resolve([f]); }, () => resolve([]));
    else if (entry.isDirectory) {
      const reader = entry.createReader(), all = [];
      const read = () => reader.readEntries(async (ents) => {
        if (!ents.length) { const nested = await Promise.all(all.map((en) => walk(en, `${prefix}${entry.name}/`))); resolve(nested.flat()); }
        else { all.push(...ents); read(); }
      }, () => resolve([]));
      read();
    } else resolve([]);
  });
  drop.addEventListener("drop", async (e) => {
    e.preventDefault();
    const items = [...(e.dataTransfer.items || [])].map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);
    if (items.length) addFiles((await Promise.all(items.map((en) => walk(en)))).flat());
    else addFiles(e.dataTransfer.files);
  });

  /* ---------- Envoi ---------- */
  let sent = 0, totalBytes = 0, t0 = 0;
  const progress = (step) => {
    const pct = totalBytes ? Math.min(100, (sent / totalBytes) * 100) : 0;
    $("[data-pct]").textContent = `${pct.toFixed(0)} %`;
    $("[data-bar]").style.transform = `scaleX(${pct / 100})`;
    const secs = (performance.now() - t0) / 1000, speed = sent / Math.max(secs, 0.5);
    const left = speed > 0 ? (totalBytes - sent) / speed : 0;
    $("[data-speed]").textContent = sent ? `${fmtSize(sent)} / ${fmtSize(totalBytes)} · ${fmtSize(speed)}/s · ${left > 60 ? `${Math.ceil(left / 60)} min` : `${Math.ceil(left)} s`} restantes` : "";
    if (step) $("[data-step]").textContent = step;
  };

  // envoi d'un morceau, avec suivi de la progression et nouvelles tentatives
  const putPart = (tid, fileId, uploadId, n, blob, count = true) => new Promise((resolve, reject) => {
    let attempt = 0;
    const go = () => {
      const xhr = new XMLHttpRequest();
      let last = 0;
      xhr.open("PUT", `${API}/api/admin/transfers/${tid}/files/${fileId}/parts/${n}?uploadId=${encodeURIComponent(uploadId)}`);
      xhr.setRequestHeader("authorization", `Bearer ${token}`);
      xhr.upload.onprogress = (e) => { if (!count) return; sent += e.loaded - last; last = e.loaded; progress(); };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) { try { resolve(JSON.parse(xhr.responseText)); } catch { reject(new Error("Réponse invalide")); } }
        else retry();
      };
      xhr.onerror = retry;
      function retry() {
        sent -= last; progress();
        if (xhr.status === 401) return reject(new Error("Session expirée"));
        if (++attempt > 5) return reject(new Error("Connexion perdue, réessayez"));
        setTimeout(go, 1000 * 2 ** attempt);
      }
      xhr.send(blob);
    };
    go();
  });

  const uploadFile = async (tid, file, name) => {
    const { fileId, uploadId } = await api(`/api/admin/transfers/${tid}/files`, { method: "POST", body: JSON.stringify({ name, size: file.size, type: file.type }) });
    const count = Math.max(1, Math.ceil(file.size / CHUNK));
    const parts = new Array(count);
    let next = 0;
    const worker = async () => {
      while (next < count) {
        const i = next++;
        parts[i] = await putPart(tid, fileId, uploadId, i + 1, file.slice(i * CHUNK, Math.min(file.size, (i + 1) * CHUNK)));
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, count) }, worker));
    await api(`/api/admin/transfers/${tid}/files/${fileId}/complete`, { method: "POST", body: JSON.stringify({ uploadId, parts }) });
    return { id: fileId, name, type: file.type || "application/octet-stream" };
  };

  // .zip créé à la volée dans le navigateur (sans recompresser photos et vidéos) et envoyé au fur et à mesure
  const uploadZip = async (tid, list, zipName) => {
    const { fileId, uploadId } = await api(`/api/admin/transfers/${tid}/files`, { method: "POST", body: JSON.stringify({ name: zipName, type: "application/zip" }) });
    const parts = [];
    let buf = [], bufLen = 0, done = false, error = null;
    const zip = new fflate.Zip((err, chunk, final) => { if (err) error = err; else { buf.push(chunk); bufLen += chunk.length; } if (final) done = true; });
    const flush = async (force) => {
      while (bufLen >= CHUNK || (force && bufLen > 0)) {
        const size = Math.min(CHUNK, bufLen);
        const out = new Uint8Array(size);
        let off = 0;
        while (off < size) {
          const c = buf[0], take = Math.min(c.length, size - off);
          out.set(c.subarray(0, take), off); off += take;
          if (take === c.length) buf.shift(); else buf[0] = c.subarray(take);
        }
        bufLen -= size;
        // la progression suit les octets lus dans les fichiers, pas ceux du .zip
        parts.push(await putPart(tid, fileId, uploadId, parts.length + 1, new Blob([out]), false));
      }
    };
    const used = new Set();
    for (const { file, path } of list) {
      let name = path, k = 1;
      while (used.has(name)) name = path.replace(/(\.[^.]*)?$/, ` (${k++})$1`);
      used.add(name);
      const entry = new fflate.ZipPassThrough(name);
      entry.mtime = file.lastModified || Date.now();
      zip.add(entry);
      const reader = file.stream().getReader();
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        entry.push(value);
        sent += value.length; progress();
        if (error) throw error;
        await flush(false);
      }
      entry.push(new Uint8Array(0), true);
      await flush(false);
    }
    zip.end();
    if (error) throw error;
    await flush(true);
    await api(`/api/admin/transfers/${tid}/files/${fileId}/complete`, { method: "POST", body: JSON.stringify({ uploadId, parts }) });
    return { id: fileId, name: zipName, type: "application/zip" };
  };

  const safeZipName = (title) => (title.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "Trame-Studio") + ".zip";

  let busy = false;
  addEventListener("beforeunload", (e) => { if (busy) { e.preventDefault(); e.returnValue = ""; } });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!files.length || busy) return;
    const fd = new FormData(form);
    const title = String(fd.get("title") || "").trim() || "Vos fichiers";
    const asZip = form.elements.zip.checked && !form.elements.zip.disabled;
    busy = true; form.hidden = true; $("[data-progress]").hidden = false; $("[data-done]").hidden = true;
    sent = 0; totalBytes = files.reduce((s, f) => s + f.file.size, 0); t0 = performance.now();
    try {
      progress("Préparation de l'envoi…");
      const { id } = await api("/api/admin/transfers", { method: "POST", body: JSON.stringify({ title, message: fd.get("message"), days: Number(fd.get("days")) }) });
      const done = [];
      if (asZip) {
        progress("Création du .zip et envoi…");
        done.push(await uploadZip(id, files, safeZipName(title)));
      } else {
        for (const [i, f] of files.entries()) {
          progress(`Envoi de ${f.path} (${i + 1}/${files.length})…`);
          done.push(await uploadFile(id, f.file, f.path.split("/").pop()));
        }
      }
      progress("Publication du lien…");
      await api(`/api/admin/transfers/${id}/finalize`, { method: "POST", body: JSON.stringify({ files: done }) });
      const link = shareUrl(id);
      $("[data-link]").value = link;
      $("[data-open]").href = link;
      $("[data-mail]").href = `mailto:?subject=${encodeURIComponent(`${title} — Trame Studio`)}&body=${encodeURIComponent(`Bonjour,\n\nVos fichiers sont prêts : ${link}\n\nÀ bientôt,\nTrame Studio`)}`;
      $("[data-progress]").hidden = true; $("[data-done]").hidden = false;
      files = []; renderFiles(); form.reset();
      loadList();
    } catch (err) {
      $("[data-step]").textContent = `${err.message}. Les fichiers déjà envoyés restent dans l'historique (statut « incomplet ») : supprimez-les puis relancez.`;
      form.hidden = false;
      loadList();
    } finally { busy = false; }
  });

  $("[data-copy]").addEventListener("click", async () => {
    const inp = $("[data-link]");
    try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand("copy"); }
    $("[data-copy]").textContent = "Copié ✓"; setTimeout(() => ($("[data-copy]").textContent = "Copier"), 1800);
  });
  $("[data-again]").addEventListener("click", () => { $("[data-done]").hidden = true; form.hidden = false; });

  /* ---------- Historique ---------- */
  const loadList = async () => {
    const ul = $("[data-list]");
    try {
      const list = await api("/api/admin/transfers");
      if (!list.length) { ul.innerHTML = `<li class="xlist__empty">Aucun envoi pour le moment.</li>`; return; }
      ul.innerHTML = list.map((t) => {
        const state = t.status !== "ready" ? ["Incomplet", "is-warn"] : t.expired ? ["Expiré", "is-off"] : ["En ligne", "is-on"];
        return `<li>
          <div class="xlist__main"><b>${esc(t.title)}</b><small>${fmtSize(t.size)} · ${t.expires ? `→ ${new Date(t.expires).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}` : "sans limite"}</small></div>
          <span class="xbadge ${state[1]}">${state[0]}</span>
          <span class="xlist__dl" title="Téléchargements">↓ ${t.downloads}</span>
          <div class="xlist__act">
            ${t.status === "ready" ? `<button class="pchip" type="button" data-copy-id="${esc(t.id)}">Copier</button><a class="pchip" href="${esc(shareUrl(t.id))}" target="_blank" rel="noopener">↗</a>` : ""}
            <button class="pchip pchip--danger" type="button" data-del="${esc(t.id)}" data-title="${esc(t.title)}" aria-label="Supprimer">✕</button>
          </div>
        </li>`;
      }).join("");
    } catch (err) { ul.innerHTML = `<li class="xlist__empty">${esc(err.message)}</li>`; }
  };
  $("[data-refresh]").addEventListener("click", loadList);
  $("[data-list]").addEventListener("click", async (e) => {
    const c = e.target.closest("[data-copy-id]");
    if (c) { try { await navigator.clipboard.writeText(shareUrl(c.dataset.copyId)); c.textContent = "Copié ✓"; } catch { prompt("Lien :", shareUrl(c.dataset.copyId)); } return; }
    const d = e.target.closest("[data-del]");
    if (d && confirm(`Supprimer définitivement « ${d.dataset.title} » ? Le lien ne fonctionnera plus.`)) {
      d.disabled = true; d.textContent = "Suppression…";
      try { await api(`/api/admin/transfers/${d.dataset.del}`, { method: "DELETE" }); } catch (err) { alert(err.message); }
      loadList();
    }
  });

  if (token) { api("/api/admin/transfers").then(() => { show("app"); loadList(); }).catch(() => show("login")); }
  else show("login");
})();
