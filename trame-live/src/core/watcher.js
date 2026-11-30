/* ==========================================================================
   Surveillance du dossier où Imaging Edge Desktop enregistre les photos.
   - Attend que chaque fichier soit entièrement écrit (taille stable + JPEG complet).
   - Regroupe RAW + JPEG de même nom : le JPEG est prioritaire (meilleure qualité,
     pas de traitement) ; si seul le RAW arrive, on attend un court instant le
     JPEG puis on utilise l'aperçu embarqué dans le RAW.
   ========================================================================== */
const path = require("path");
const fs = require("fs");
const chokidar = require("chokidar");
const { makePreview, jpegComplete } = require("./previews");
const { Session } = require("./session");

const JPEG_EXT = new Set([".jpg", ".jpeg"]);
const OTHER_EXT = new Set([".png", ".tif", ".tiff"]);
const RAW_EXT = new Set([".arw"]);
const RAW_WAIT_MS = 700;            // délai d'attente du JPEG jumeau quand le RAW arrive en premier

const kindOf = (file) => {
  const ext = path.extname(file).toLowerCase();
  if (JPEG_EXT.has(ext) || OTHER_EXT.has(ext)) return "jpeg";
  if (RAW_EXT.has(ext)) return "raw";
  return null;
};

class FolderWatcher {
  /**
   * @param {Session} session
   * @param {{cacheDir:string, includeExisting:boolean, log?:Function}} opts
   */
  constructor(session, opts) {
    this.session = session;
    this.cacheDir = opts.cacheDir;
    this.includeExisting = !!opts.includeExisting;
    this.log = opts.log || (() => {});
    this.groups = new Map();   // nom de base → { jpeg, raw, done, timer, busy, again }
    this.watcher = null;
  }

  start() {
    this.watcher = chokidar.watch(this.session.folder, {
      ignoreInitial: !this.includeExisting,
      depth: 0,                                  // uniquement le dossier choisi
      ignored: (p) => /(^|[/\\])\./.test(path.basename(p)) || /\.(tmp|part|crdownload)$/i.test(p),
      awaitWriteFinish: { stabilityThreshold: 350, pollInterval: 80 },
      usePolling: false,
    });
    this.watcher.on("add", (f) => this.onFile(f));
    this.watcher.on("change", (f) => this.onFile(f));
    this.watcher.on("unlink", (f) => this.onRemove(f));
    this.watcher.on("error", (e) => this.log("Surveillance :", e.message));
    return new Promise((resolve) => this.watcher.on("ready", () => { this.ready = true; resolve(); }));
  }

  async stop() {
    for (const g of this.groups.values()) clearTimeout(g.timer);
    if (this.watcher) await this.watcher.close();
    this.watcher = null;
  }

  group(base) {
    if (!this.groups.has(base)) this.groups.set(base, { jpeg: null, raw: null, done: null, timer: null, busy: false, again: false });
    return this.groups.get(base);
  }

  onFile(file) {
    const kind = kindOf(file);
    if (!kind) return;
    const base = path.basename(file, path.extname(file));
    const g = this.group(base);
    g[kind] = file;
    if (!this.ready) g.initial = true;           // photo déjà présente au lancement
    if (kind === "jpeg") {
      clearTimeout(g.timer);
      this.process(base);
    } else if (!g.jpeg) {
      // le RAW arrive souvent juste avant le JPEG : on lui laisse un instant
      clearTimeout(g.timer);
      g.timer = setTimeout(() => this.process(base), RAW_WAIT_MS);
    }
  }

  onRemove(file) {
    const kind = kindOf(file);
    if (!kind) return;
    const base = path.basename(file, path.extname(file));
    const g = this.groups.get(base);
    if (!g) return;
    g[kind] = null;
    if (!g.jpeg && !g.raw) { this.groups.delete(base); this.session.remove(base); }
  }

  async process(base) {
    const g = this.group(base);
    if (g.busy) { g.again = true; return; }
    const source = g.jpeg ? "jpeg" : g.raw ? "raw" : null;
    if (!source) return;
    const file = g[source];
    // déjà affiché depuis le JPEG : un RAW qui arrive après ne change rien
    if (g.done === "jpeg" && source === "raw") return;
    g.busy = true;
    const t0 = Date.now();
    try {
      if (source === "jpeg" && JPEG_EXT.has(path.extname(file).toLowerCase())) {
        // sécurité supplémentaire : le JPEG doit être complet
        for (let i = 0; i < 20 && !(await jpegComplete(file)); i++) await new Promise((r) => setTimeout(r, 150));
      }
      const id = Session.idFor(base);
      const dims = await makePreview(file, source, path.join(this.cacheDir, `${id}.jpg`), path.join(this.cacheDir, `${id}_t.jpg`));
      let time = Date.now();
      try { time = (await fs.promises.stat(file)).mtimeMs; } catch {}
      // pour les photos déjà présentes au lancement, on garde l'ordre de prise de vue
      this.session.upsert(base, { files: { jpeg: g.jpeg, raw: g.raw }, source, width: dims.width, height: dims.height, time: g.initial ? time : Date.now() });
      g.done = source;
      this.log(`${path.basename(file)} → aperçu en ${Date.now() - t0} ms`);
    } catch (e) {
      this.log(`Impossible de lire ${path.basename(file)} : ${e.message}`);
    } finally {
      g.busy = false;
      if (g.again) { g.again = false; this.process(base); }
    }
  }
}

module.exports = { FolderWatcher, kindOf };
