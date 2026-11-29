/* ==========================================================================
   TRAME STUDIO — page de téléchargement (lien envoyé au client)
   ========================================================================== */
(() => {
  "use strict";
  const API = ((window.TRAME_ENVOI || {}).api || "").replace(/\/+$/, "");
  const $ = (s, el = document) => el.querySelector(s);
  const box = $("[data-dl]");
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtSize = (n) => {
    if (n < 1024) return `${n} o`;
    const u = ["Ko", "Mo", "Go", "To"]; let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return `${n.toFixed(n < 10 ? 1 : 0).replace(".", ",")} ${u[i]}`;
  };
  const fmtDate = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const kind = (f) => /^image\//.test(f.type) ? "Photo" : /^video\//.test(f.type) ? "Vidéo" : /zip/.test(f.type) || /\.zip$/i.test(f.name) ? "Archive" : /pdf/.test(f.type) ? "PDF" : "Fichier";
  $("[data-year]").textContent = new Date().getFullYear();

  const id = new URLSearchParams(location.search).get("id") || "";
  const state = (title, text) => {
    box.innerHTML = `<p class="pk">Trame Studio</p><h1 class="xh1">${esc(title)}</h1><p class="plead">${esc(text)}</p><div class="pctas"><a class="btn" href="contact.html">Nous contacter →</a></div>`;
  };
  if (!API || !/^[A-Za-z0-9_-]{22}$/.test(id)) return state("Lien invalide.", "Vérifiez l'adresse reçue, ou demandez-nous un nouveau lien.");

  fetch(`${API}/api/t/${id}`).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (res.status === 410) return state("Ce lien a expiré.", "Les fichiers ne sont plus disponibles. Écrivez-nous et on vous renvoie un lien.");
    if (!res.ok) return state("Fichiers introuvables.", data.error || "Cet envoi n'existe pas ou a été supprimé.");

    const url = (f, inline) => `${API}/api/t/${id}/f/${f.id}${inline ? "?inline=1" : ""}`;
    const imgs = data.files.filter((f) => /^image\/(jpe?g|png|webp|gif|avif)$/.test(f.type) && f.size < 25 * 1024 * 1024).slice(0, 12);
    document.title = `${data.title} — Trame Studio`;
    box.innerHTML = `
      <p class="pk">Vos fichiers sont prêts</p>
      <h1 class="xh1">${esc(data.title)}</h1>
      ${data.message ? `<p class="plead xdl__msg">${esc(data.message).replace(/\n/g, "<br>")}</p>` : ""}
      <div class="xdl__meta">
        <span><b>${data.files.length}</b> fichier${data.files.length > 1 ? "s" : ""}</span>
        <span><b>${fmtSize(data.size)}</b> au total</span>
        <span>${data.expires ? `Disponible jusqu'au <b>${fmtDate(data.expires)}</b>` : "Disponible <b>sans limite de durée</b>"}</span>
      </div>
      ${imgs.length ? `<div class="xdl__grid">${imgs.map((f) => `<a href="${esc(url(f))}"><img src="${esc(url(f, true))}" alt="${esc(f.name)}" loading="lazy"></a>`).join("")}</div>` : ""}
      <div class="pctas xdl__all">
        ${data.files.length === 1
          ? `<a class="btn" href="${esc(url(data.files[0]))}">Télécharger · ${fmtSize(data.size)} ↓</a>`
          : `<button class="btn" type="button" data-all>Tout télécharger · ${fmtSize(data.size)} ↓</button>`}
      </div>
      <ul class="xfiles xfiles--dl">${data.files.map((f) => `
        <li><span class="xfiles__k">${kind(f)}</span><span>${esc(f.name)}</span><small>${fmtSize(f.size)}</small><a class="pchip" href="${esc(url(f))}" aria-label="Télécharger ${esc(f.name)}">↓</a></li>`).join("")}
      </ul>
      <p class="xdl__note">Fichiers envoyés par <a href="index.html">Trame Studio</a>. Pensez à les enregistrer avant la date d'expiration.</p>`;

    const all = $("[data-all]");
    if (all) all.addEventListener("click", async () => {
      all.disabled = true;
      for (const [i, f] of data.files.entries()) {
        all.textContent = `Téléchargement ${i + 1}/${data.files.length}…`;
        const a = document.createElement("a");
        a.href = url(f); a.rel = "noopener"; document.body.append(a); a.click(); a.remove();
        await new Promise((r) => setTimeout(r, 1200));
      }
      all.textContent = "Téléchargements lancés ✓";
      const note = document.createElement("p");
      note.className = "xdl__note";
      note.textContent = "Si votre navigateur demande l'autorisation de télécharger plusieurs fichiers, acceptez-la.";
      all.after(note);
    });
  }).catch(() => state("Connexion impossible.", "Vérifiez votre connexion Internet puis rechargez la page."));
})();
