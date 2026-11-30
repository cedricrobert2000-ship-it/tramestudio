/* ==========================================================================
   Cœur de Trame Live, indépendant d'Electron (utilisable aussi en ligne de
   commande pour les tests) : session + surveillance + serveur web.
   ========================================================================== */
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { EventEmitter } = require("events");
const { Session } = require("./session");
const { FolderWatcher, kindOf } = require("./watcher");
const { LiveServer } = require("./server");
const { listAddresses } = require("./network");
const { endExiftool } = require("./previews");

const DEFAULT_THEME_DIR = path.join(__dirname, "..", "..", "theme");

/** Lit le thème : dossier personnalisé (s'il existe) sinon thème par défaut. */
function loadTheme(themeDirs) {
  for (const dir of themeDirs) {
    const file = path.join(dir, "theme.json");
    if (!fs.existsSync(file)) continue;
    try {
      const t = JSON.parse(fs.readFileSync(file, "utf8"));
      const logo = path.join(dir, path.basename(t.logo || "logo.svg"));
      return { studio: t.studio || "Trame", colors: t.couleurs || {}, logoPath: fs.existsSync(logo) ? logo : path.join(DEFAULT_THEME_DIR, "logo.svg") };
    } catch { /* thème illisible : on passe au suivant */ }
  }
  return { studio: "Trame", colors: {}, logoPath: path.join(DEFAULT_THEME_DIR, "logo.svg") };
}

/** Nombre de photos déjà présentes dans un dossier (pour proposer « nouvelle session »). */
function countExisting(folder) {
  try {
    const names = new Set();
    for (const f of fs.readdirSync(folder)) if (!f.startsWith(".") && kindOf(f)) names.add(path.basename(f, path.extname(f)));
    return names.size;
  } catch { return 0; }
}

class TrameLive extends EventEmitter {
  /**
   * @param {{folder:string, includeExisting?:boolean, port?:number, pin?:string|null,
   *          themeDirs?:string[], log?:Function}} opts
   */
  constructor(opts) {
    super();
    this.opts = { port: 8000, themeDirs: [], ...opts };
    this.log = opts.log || ((...a) => console.log("[Trame Live]", ...a));
    this.pin = opts.pin || null;
    this.cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "trame-live-"));
    this.clientCount = 0;
  }

  theme() { return loadTheme([...this.opts.themeDirs, DEFAULT_THEME_DIR]); }

  async start() {
    this.session = new Session(this.opts.folder);
    this.server = new LiveServer({
      session: this.session, cacheDir: this.cacheDir, log: this.log,
      theme: () => this.theme(), pin: () => this.pin,
      onClients: (n) => { if (n !== this.clientCount) { this.clientCount = n; this.emit("change"); } },
    });
    this.port = await this.server.listen(this.opts.port);
    await this.startWatcher(this.opts.includeExisting);
    for (const ev of ["add", "remove", "fav"]) this.session.on(ev, () => this.emit("change"));
    this.log(`Serveur prêt sur le port ${this.port}, dossier : ${this.opts.folder}`);
    return this;
  }

  async startWatcher(includeExisting) {
    this.watcher = new FolderWatcher(this.session, { cacheDir: this.cacheDir, includeExisting, log: this.log });
    await this.watcher.start();
  }

  /** Nouvelle session : on repart d'une liste vide (seules les nouvelles photos s'affichent). */
  async newSession({ folder, includeExisting = false } = {}) {
    await this.watcher.stop();
    if (folder) this.opts.folder = folder;
    this.clearCache();
    this.session.removeAllListeners();
    this.session = new Session(this.opts.folder);
    for (const ev of ["add", "remove", "fav"]) this.session.on(ev, () => this.emit("change"));
    this.server.bindSession(this.session);
    await this.startWatcher(includeExisting);
    this.emit("change");
  }

  setPin(enabled) {
    this.pin = enabled ? String(crypto.randomInt(0, 10000)).padStart(4, "0") : null;
    this.server.revokeTokens();          // les écrans déjà connectés doivent saisir le nouveau code
    this.emit("change");
    return this.pin;
  }

  info() {
    const addresses = listAddresses();
    return {
      folder: this.opts.folder,
      port: this.port,
      addresses: addresses.map((a) => ({ ...a, url: `http://${a.address}:${this.port}` })),
      url: addresses[0] ? `http://${addresses[0].address}:${this.port}` : `http://localhost:${this.port}`,
      pin: this.pin,
      count: this.session ? this.session.photos.size : 0,
      favCount: this.session ? this.session.favCount() : 0,
      clients: this.clientCount,
    };
  }

  favoritesExport() { return this.session.favoritesExport(); }

  clearCache() {
    for (const f of fs.readdirSync(this.cacheDir)) { try { fs.unlinkSync(path.join(this.cacheDir, f)); } catch {} }
  }

  /** Arrêt propre : serveur, surveillance, exiftool, puis suppression du cache d'aperçus. */
  async stop() {
    try { if (this.watcher) await this.watcher.stop(); } catch {}
    try { if (this.server) await this.server.close(); } catch {}
    await endExiftool();
    try { fs.rmSync(this.cacheDir, { recursive: true, force: true }); } catch {}
    this.log("Arrêté, cache vidé.");
  }
}

module.exports = { TrameLive, countExisting, loadTheme };
