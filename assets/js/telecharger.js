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
    const imgs = data.files.filter((f) => /^image\/(jpe?g|png|webp|gif|avif)$/.test(f.type) && f.size < 25 * 1024 * 1024).slice(0, 6);
    // fond : première photo de l'envoi, sinon fond noir
    if (imgs.length) {
      const bg = $(".xbg img");
      bg.addEventListener("load", () => document.body.classList.add("has-bg"), { once: true });
      bg.src = url(imgs[0], true);
    }
    document.title = `${data.title} — Trame Studio`;
    box.innerHTML = `
      <p class="pk">Vos fichiers sont prêts</p>
      <h1 class="xh1">${esc(data.title)}</h1>
      ${data.message ? `<p class="xdl__msg">${esc(data.message)}</p>` : ""}
      <p class="xdl__meta">${data.files.length} fichier${data.files.length > 1 ? "s" : ""} · ${fmtSize(data.size)} · ${data.expires ? `jusqu'au ${fmtDate(data.expires)}` : "sans limite"}</p>
      ${imgs.length > 1 ? `<div class="xdl__grid">${imgs.map((f) => `<a href="${esc(url(f))}" aria-label="Télécharger ${esc(f.name)}"><img src="${esc(url(f, true))}" alt="" loading="lazy"></a>`).join("")}</div>` : ""}
      ${data.files.length === 1
        ? `<a class="btn xdl__btn" href="${esc(url(data.files[0]))}">Télécharger ↓</a>`
        : `<button class="btn xdl__btn" type="button" data-all>Tout télécharger ↓</button>`}
      ${data.files.length > 1 ? `<ul class="xfiles xfiles--dl">${data.files.map((f) => `
        <li><span>${esc(f.name)}</span><small>${fmtSize(f.size)}</small><a class="pchip" href="${esc(url(f))}" aria-label="Télécharger ${esc(f.name)}">↓</a></li>`).join("")}
      </ul>` : `<p class="xdl__file">${esc(data.files[0].name)} · ${fmtSize(data.files[0].size)}</p>`}`;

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
      all.title = "Si votre navigateur demande l'autorisation de télécharger plusieurs fichiers, acceptez-la.";
    });
  }).catch(() => state("Connexion impossible.", "Vérifiez votre connexion Internet puis rechargez la page."));
})();
