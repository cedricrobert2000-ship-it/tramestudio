/* ==========================================================================
   Serveur web local (réseau du studio uniquement, aucune connexion Internet).
     GET  /                 page web (Live + Galerie)
     GET  /events           flux temps réel (Server-Sent Events)
     GET  /api/state        état complet de la session
     POST /api/fav          { id, fav } → favori synchronisé sur tous les écrans
     GET  /api/favoris.txt  export des favoris (pour Lightroom Classic)
     POST /api/pin          { pin } → accès quand la session est protégée
     GET  /p/:id.jpg        grand aperçu   ·   /t/:id.jpg  vignette
     GET  /theme.css, /logo apparence (modifiable sans toucher au code)
   ========================================================================== */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const WEB = path.join(__dirname, "..", "web");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".json": "application/json" };
const SECURITY = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

class LiveServer {
  /**
   * @param {object} o
   * @param {import('./session').Session} o.session
   * @param {string} o.cacheDir
   * @param {() => object} o.theme   renvoie { studio, colors, logoPath }
   * @param {() => string|null} o.pin  code PIN actif (ou null)
   */
  constructor(o) {
    this.o = o;
    this.clients = new Set();
    this.tokens = new Set();          // jetons d'accès délivrés après saisie du PIN
    this.attempts = new Map();        // anti-essais répétés : ip → {n, until}
    this.server = http.createServer((req, res) => this.handle(req, res).catch((e) => {
      if (!res.headersSent) this.send(res, 500, "Erreur interne", "text/plain; charset=utf-8");
      this.o.log && this.o.log("Serveur :", e.message);
    }));
    this.server.keepAliveTimeout = 65000;
    this.heartbeat = setInterval(() => this.broadcast("ping", { t: Date.now() }), 15000);
    this.bindSession(o.session);
  }

  bindSession(session) {
    if (this.session && this.listeners) for (const [ev, fn] of this.listeners) this.session.off(ev, fn);
    this.session = session;
    this.listeners = [
      ["add", (p) => this.broadcast("add", p)],
      ["update", (p) => this.broadcast("update", p)],
      ["remove", (p) => this.broadcast("remove", p)],
      ["fav", (p) => this.broadcast("fav", p)],
    ];
    for (const [ev, fn] of this.listeners) session.on(ev, fn);
    this.broadcast("reset", this.state());
  }

  /** Démarre l'écoute ; si le port est pris, essaie les suivants. */
  listen(port) {
    return new Promise((resolve, reject) => {
      let p = port, tries = 0;
      const tryListen = () => {
        this.server.once("error", (e) => {
          if (e.code === "EADDRINUSE" && tries++ < 20) { p++; tryListen(); } else reject(e);
        });
        this.server.listen(p, "0.0.0.0", () => { this.port = p; resolve(p); });
      };
      tryListen();
    });
  }

  close() {
    clearInterval(this.heartbeat);
    for (const c of this.clients) { try { c.end(); } catch {} }
    this.clients.clear();
    return new Promise((r) => { this.server.close(() => r()); this.server.closeAllConnections && this.server.closeAllConnections(); });
  }

  revokeTokens() { this.tokens.clear(); this.broadcast("locked", {}); for (const c of this.clients) { try { c.end(); } catch {} } this.clients.clear(); }

  state() {
    const t = this.o.theme();
    return { studio: t.studio, count: this.session.photos.size, favCount: this.session.favCount(), photos: this.session.list(), startedAt: this.session.startedAt };
  }

  broadcast(event, data) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of this.clients) { try { c.write(msg); } catch {} }
    if (this.o.onClients) this.o.onClients(this.clients.size);
  }

  send(res, status, body, type = "application/json; charset=utf-8", extra = {}) {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...SECURITY, ...extra });
    res.end(body);
  }

  json(res, status, data) { this.send(res, status, JSON.stringify(data)); }

  authorized(req) {
    if (!this.o.pin()) return true;
    const m = /(?:^|;\s*)tl=([a-f0-9]{48})/.exec(req.headers.cookie || "");
    return !!(m && this.tokens.has(m[1]));
  }

  async body(req, max = 4096) {
    let data = "";
    for await (const chunk of req) { data += chunk; if (data.length > max) throw new Error("Requête trop grande"); }
    try { return JSON.parse(data || "{}"); } catch { return {}; }
  }

  serveFile(res, file, cache) {
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return this.send(res, 404, "Introuvable", "text/plain; charset=utf-8");
      res.writeHead(200, { "content-type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "content-length": st.size, "cache-control": cache || "no-cache", ...SECURITY });
      fs.createReadStream(file).pipe(res);
    });
  }

  async handle(req, res) {
    const url = new URL(req.url, "http://local");
    const p = url.pathname;

    // fichiers de l'interface (toujours accessibles : la page affiche l'écran du PIN)
    if (req.method === "GET" && (p === "/" || p === "/index.html")) return this.serveFile(res, path.join(WEB, "index.html"));
    if (req.method === "GET" && /^\/(app\.js|app\.css|fonts\/[\w-]+\.woff2)$/.test(p)) return this.serveFile(res, path.join(WEB, p), "max-age=300");
    if (req.method === "GET" && p === "/theme.css") return this.send(res, 200, themeCss(this.o.theme()), "text/css; charset=utf-8");
    if (req.method === "GET" && p === "/logo") {
      const t = this.o.theme();
      return this.serveFile(res, t.logoPath, "max-age=60");
    }
    if (req.method === "GET" && p === "/api/info") {
      const t = this.o.theme();
      return this.json(res, 200, { studio: t.studio, pin: !!this.o.pin(), ok: this.authorized(req) });
    }

    // code PIN
    if (req.method === "POST" && p === "/api/pin") {
      const ip = req.socket.remoteAddress || "";
      const a = this.attempts.get(ip) || { n: 0, until: 0 };
      if (Date.now() < a.until) return this.json(res, 429, { error: "Trop d'essais, patientez une minute." });
      const { pin } = await this.body(req);
      const expected = this.o.pin();
      if (!expected) return this.json(res, 200, { ok: true });
      const ok = typeof pin === "string" && pin.length === expected.length && crypto.timingSafeEqual(Buffer.from(pin), Buffer.from(expected));
      if (!ok) {
        a.n++; if (a.n >= 5) { a.n = 0; a.until = Date.now() + 60000; }
        this.attempts.set(ip, a);
        return this.json(res, 401, { error: "Code incorrect" });
      }
      this.attempts.delete(ip);
      const token = crypto.randomBytes(24).toString("hex");
      this.tokens.add(token);
      return this.send(res, 200, JSON.stringify({ ok: true }), "application/json; charset=utf-8", { "set-cookie": `tl=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200` });
    }

    if (!this.authorized(req)) return this.json(res, 401, { error: "Code PIN requis" });

    // flux temps réel
    if (req.method === "GET" && p === "/events") {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no", ...SECURITY });
      res.write(`retry: 2000\nevent: reset\ndata: ${JSON.stringify(this.state())}\n\n`);
      this.clients.add(res);
      if (this.o.onClients) this.o.onClients(this.clients.size);
      req.on("close", () => { this.clients.delete(res); if (this.o.onClients) this.o.onClients(this.clients.size); });
      return;
    }
    if (req.method === "GET" && p === "/api/state") return this.json(res, 200, this.state());

    if (req.method === "POST" && p === "/api/fav") {
      const { id, fav } = await this.body(req);
      if (typeof id !== "string" || !this.session.setFavorite(id, !!fav)) return this.json(res, 404, { error: "Photo introuvable" });
      return this.json(res, 200, { ok: true });
    }
    if (req.method === "GET" && p === "/api/favoris.txt") {
      return this.send(res, 200, this.session.favoritesExport(), "text/plain; charset=utf-8", { "content-disposition": `attachment; filename="Trame Live - favoris.txt"` });
    }

    // aperçus : le nom de fichier vient uniquement de la liste de la session (pas de chemin libre)
    const m = /^\/(p|t)\/([a-z0-9_-]+)\.jpg$/.exec(p);
    if (req.method === "GET" && m && this.session.photos.has(m[2])) {
      const file = path.join(this.o.cacheDir, m[1] === "p" ? `${m[2]}.jpg` : `${m[2]}_t.jpg`);
      return this.serveFile(res, file, url.searchParams.has("v") ? "private, max-age=31536000, immutable" : "no-cache");
    }

    this.send(res, 404, "Introuvable", "text/plain; charset=utf-8");
  }
}

/** Feuille de style générée à partir du thème (theme.json). */
function themeCss(t) {
  const c = t.colors || {};
  const safe = (v, d) => (/^#[0-9a-f]{3,8}$|^rgba?\([\d\s.,%]+\)$/i.test(String(v || "")) ? v : d);
  return `:root{--bg:${safe(c.fond, "#000000")};--ink:${safe(c.texte, "#f2f2f2")};--muted:${safe(c.secondaire, "#8a8a8a")};--accent:${safe(c.accent, "#ffffff")};--fav:${safe(c.favori, "#ff3b4e")};}\n`;
}

module.exports = { LiveServer };
