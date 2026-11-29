/* ==========================================================================
   TRAME STUDIO — serveur d'envoi de fichiers (Cloudflare Worker + R2)

   Public (lien envoyé au client)
     GET    /api/t/:id                       infos de l'envoi (titre, message, fichiers)
     GET    /api/t/:id/f/:fileId             téléchargement d'un fichier (?inline=1 pour l'aperçu)
   Administration (en-tête Authorization: Bearer <ADMIN_PASSWORD>)
     GET    /api/admin/transfers             liste des envois
     POST   /api/admin/transfers             créer un envoi
     POST   /api/admin/transfers/:id/files   démarrer l'envoi d'un fichier (multipart)
     PUT    /api/admin/transfers/:id/files/:fileId/parts/:n?uploadId=…   envoyer un morceau
     POST   /api/admin/transfers/:id/files/:fileId/complete              terminer un fichier
     POST   /api/admin/transfers/:id/finalize                            publier l'envoi
     DELETE /api/admin/transfers/:id         supprimer l'envoi et ses fichiers
   Tâche planifiée : suppression automatique des envois expirés.

   Stockage R2 :  m/<id>.json  (informations)   ·   t/<id>/<fileId>  (fichiers)
   ========================================================================== */

const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const FILE_RE = /^[A-Za-z0-9_-]{12}$/;
const DAY = 86400000;

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });
const fail = (status, error) => json({ error }, status);

const randomId = (bytes) => {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

// comparaison à temps constant du mot de passe
async function sameSecret(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0 && a.length === b.length;
}

const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const cleanName = (v) => clean(v, 200).replace(/[\\/:*?"<>|]/g, "_") || "fichier";

async function readMeta(env, id) {
  const o = await env.BUCKET.get(`m/${id}.json`);
  return o ? o.json() : null;
}
const writeMeta = (env, meta) => env.BUCKET.put(`m/${meta.id}.json`, JSON.stringify(meta), { httpMetadata: { contentType: "application/json" } });
const expired = (meta) => meta.expires && Date.now() > meta.expires;

async function deleteTransfer(env, id) {
  let cursor;
  do {
    const list = await env.BUCKET.list({ prefix: `t/${id}/`, cursor });
    if (list.objects.length) await env.BUCKET.delete(list.objects.map((o) => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  await env.BUCKET.delete(`m/${id}.json`);
}

async function listMetas(env) {
  const metas = [];
  let cursor;
  do {
    const list = await env.BUCKET.list({ prefix: "m/", cursor });
    const batch = await Promise.all(list.objects.map((o) => env.BUCKET.get(o.key).then((r) => (r ? r.json() : null))));
    metas.push(...batch.filter(Boolean));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  return metas.sort((a, b) => b.created - a.created);
}

// en-tête Content-Disposition compatible avec les accents
const disposition = (type, name) => `${type}; filename="${name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`;

const publicMeta = (m) => ({
  id: m.id, title: m.title, message: m.message, created: m.created, expires: m.expires,
  files: m.files.map(({ id, name, size, type }) => ({ id, name, size, type })),
  size: m.files.reduce((s, f) => s + f.size, 0),
});

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  const parts = url.pathname.replace(/\/+$/, "").split("/").filter(Boolean); // ["api", ...]
  if (parts[0] !== "api") return fail(404, "Introuvable");

  /* ---------- Public ---------- */
  if (parts[1] === "t" && request.method === "GET") {
    const id = parts[2];
    if (!ID_RE.test(id || "")) return fail(404, "Lien invalide");
    const meta = await readMeta(env, id);
    if (!meta || meta.status !== "ready") return fail(404, "Cet envoi n'existe pas ou a été supprimé");
    if (expired(meta)) return fail(410, "Cet envoi a expiré");

    if (parts.length === 3) return json(publicMeta(meta));

    if (parts[3] === "f" && FILE_RE.test(parts[4] || "")) {
      const file = meta.files.find((f) => f.id === parts[4]);
      if (!file) return fail(404, "Fichier introuvable");
      const obj = await env.BUCKET.get(`t/${id}/${file.id}`, { range: request.headers, onlyIf: request.headers });
      if (!obj) return fail(404, "Fichier introuvable");
      const inline = url.searchParams.get("inline") === "1" && /^image\//.test(file.type);
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set("content-type", file.type || "application/octet-stream");
      headers.set("content-disposition", disposition(inline ? "inline" : "attachment", file.name));
      headers.set("etag", obj.httpEtag);
      headers.set("accept-ranges", "bytes");
      headers.set("cache-control", "private, max-age=3600");
      headers.set("x-content-type-options", "nosniff");
      if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers });
      let status = 200;
      if (obj.range && request.headers.has("range")) {
        const r = obj.range, start = "offset" in r ? r.offset : obj.size - r.suffix;
        const len = "length" in r ? r.length : obj.size - start;
        headers.set("content-range", `bytes ${start}-${start + len - 1}/${obj.size}`);
        headers.set("content-length", String(len));
        status = 206;
      } else {
        headers.set("content-length", String(obj.size));
        // compteur de téléchargements (approximatif), sans ralentir la réponse
        if (!inline) ctx.waitUntil((async () => {
          const m = await readMeta(env, id);
          if (m) { m.downloads = (m.downloads || 0) + 1; m.lastDownload = Date.now(); await writeMeta(env, m); }
        })());
      }
      return new Response(obj.body, { status, headers });
    }
    return fail(404, "Introuvable");
  }

  /* ---------- Administration ---------- */
  if (parts[1] !== "admin") return fail(404, "Introuvable");
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!env.ADMIN_PASSWORD || !token || !(await sameSecret(token, env.ADMIN_PASSWORD))) {
    await new Promise((r) => setTimeout(r, 400)); // freine les essais répétés
    return fail(401, "Mot de passe incorrect");
  }
  const body = async () => { try { return await request.json(); } catch { return {}; } };

  // GET /api/admin/transfers
  if (parts[2] === "transfers" && parts.length === 3 && request.method === "GET") {
    const metas = await listMetas(env);
    return json(metas.map((m) => ({ ...publicMeta(m), status: m.status, downloads: m.downloads || 0, lastDownload: m.lastDownload || null, expired: !!expired(m) })));
  }
  // POST /api/admin/transfers
  if (parts[2] === "transfers" && parts.length === 3 && request.method === "POST") {
    const b = await body();
    const days = Number(b.days);
    const meta = {
      id: randomId(16), title: clean(b.title, 120) || "Vos fichiers", message: clean(b.message, 2000),
      created: Date.now(), expires: days > 0 && days <= 365 ? Date.now() + days * DAY : null,
      files: [], status: "uploading", downloads: 0,
    };
    await writeMeta(env, meta);
    return json({ id: meta.id }, 201);
  }

  const id = parts[3];
  if (parts[2] !== "transfers" || !ID_RE.test(id || "")) return fail(404, "Introuvable");

  // DELETE /api/admin/transfers/:id
  if (parts.length === 4 && request.method === "DELETE") {
    await deleteTransfer(env, id);
    return json({ ok: true });
  }

  const meta = await readMeta(env, id);
  if (!meta) return fail(404, "Envoi introuvable");

  // POST /api/admin/transfers/:id/files  → démarre un envoi en plusieurs morceaux
  if (parts[4] === "files" && parts.length === 5 && request.method === "POST") {
    const b = await body();
    const fileId = randomId(9);
    const mpu = await env.BUCKET.createMultipartUpload(`t/${id}/${fileId}`, {
      httpMetadata: { contentType: clean(b.type, 100) || "application/octet-stream" },
      customMetadata: { name: cleanName(b.name) },
    });
    return json({ fileId, uploadId: mpu.uploadId }, 201);
  }

  const fileId = parts[5];
  if (parts[4] === "files" && FILE_RE.test(fileId || "")) {
    const key = `t/${id}/${fileId}`;
    // PUT …/parts/:n?uploadId=…
    if (parts[6] === "parts" && request.method === "PUT") {
      const n = Number(parts[7]);
      const uploadId = url.searchParams.get("uploadId") || "";
      if (!(n >= 1 && n <= 10000) || !uploadId) return fail(400, "Morceau invalide");
      const part = await env.BUCKET.resumeMultipartUpload(key, uploadId).uploadPart(n, request.body);
      return json({ partNumber: part.partNumber, etag: part.etag });
    }
    // POST …/complete
    if (parts[6] === "complete" && request.method === "POST") {
      const b = await body();
      if (!b.uploadId || !Array.isArray(b.parts) || !b.parts.length) return fail(400, "Envoi incomplet");
      const obj = await env.BUCKET.resumeMultipartUpload(key, b.uploadId).complete(b.parts.map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag) })));
      return json({ size: obj.size });
    }
  }

  // POST /api/admin/transfers/:id/finalize  → publie l'envoi avec la liste des fichiers
  if (parts[4] === "finalize" && request.method === "POST") {
    const b = await body();
    const files = [];
    for (const f of Array.isArray(b.files) ? b.files.slice(0, 2000) : []) {
      if (!FILE_RE.test(f.id || "")) continue;
      const head = await env.BUCKET.head(`t/${id}/${f.id}`);
      if (head) files.push({ id: f.id, name: cleanName(f.name), size: head.size, type: clean(f.type, 100) || "application/octet-stream" });
    }
    if (!files.length) return fail(400, "Aucun fichier reçu");
    meta.files = files;
    meta.status = "ready";
    await writeMeta(env, meta);
    return json(publicMeta(meta));
  }

  return fail(404, "Introuvable");
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get("origin") || "";
    const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    const cors = allowed.includes(origin)
      ? { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS", "access-control-allow-headers": "authorization, content-type, range", "access-control-expose-headers": "content-length, content-range, content-disposition", "access-control-max-age": "86400", vary: "origin" }
      : {};
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    let res;
    try { res = await handle(request, env, ctx); }
    catch (e) { res = fail(500, "Erreur du serveur, réessayez"); }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },

  // tous les jours : suppression des envois expirés
  async scheduled(event, env, ctx) {
    const metas = await listMetas(env);
    for (const m of metas) if (expired(m)) await deleteTransfer(env, m.id);
  },
};
