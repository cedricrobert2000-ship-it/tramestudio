/* ==========================================================================
   Session de shooting : liste des photos affichées et favoris.
   Une « photo » regroupe les fichiers de même nom (DSC01234.ARW + DSC01234.JPG).
   Les favoris sont enregistrés dans le dossier surveillé :
     « Trame Live - favoris.json »  (seul fichier que l'app écrit dans ce dossier)
   ========================================================================== */
const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");

const FAV_FILE = "Trame Live - favoris.json";

class Session extends EventEmitter {
  constructor(folder) {
    super();
    this.folder = folder;
    this.photos = new Map();      // id → photo
    this.favorites = new Set();   // noms de base (sans extension), ex. « DSC01234 »
    this.startedAt = Date.now();
    this.loadFavorites();
  }

  static idFor(baseName) {
    // identifiant sûr pour les URL, dérivé du nom de fichier
    return baseName.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 120) || "photo";
  }

  get favPath() { return path.join(this.folder, FAV_FILE); }

  loadFavorites() {
    try {
      const data = JSON.parse(fs.readFileSync(this.favPath, "utf8"));
      for (const n of data.favoris || []) this.favorites.add(String(n));
    } catch { /* pas encore de favoris */ }
  }

  saveFavorites() {
    const data = {
      application: "Trame Live",
      misAJour: new Date().toISOString(),
      favoris: [...this.favorites].sort(),
    };
    const tmp = this.favPath + ".tmp";
    try {
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, this.favPath);
    } catch (e) { this.emit("warning", e); }  // dossier en lecture seule, etc.
  }

  /** Ajoute ou met à jour une photo (aperçu prêt). */
  upsert(baseName, info) {
    const id = Session.idFor(baseName);
    const existing = this.photos.get(id);
    const photo = {
      id,
      name: baseName,
      files: info.files,
      source: info.source,          // « jpeg » ou « raw » : d'où vient l'aperçu
      width: info.width,
      height: info.height,
      time: existing ? existing.time : info.time || Date.now(),
      version: existing ? existing.version + 1 : 1,
    };
    this.photos.set(id, photo);
    this.emit(existing ? "update" : "add", this.publicPhoto(photo));
    return photo;
  }

  remove(baseName) {
    const id = Session.idFor(baseName);
    if (this.photos.delete(id)) this.emit("remove", { id });
  }

  setFavorite(id, fav) {
    const photo = this.photos.get(id);
    if (!photo) return false;
    if (fav) this.favorites.add(photo.name); else this.favorites.delete(photo.name);
    this.saveFavorites();
    this.emit("fav", { id, fav: !!fav, count: this.favCount() });
    return true;
  }

  isFavorite(photo) { return this.favorites.has(photo.name); }
  favCount() { return [...this.photos.values()].filter((p) => this.isFavorite(p)).length; }

  publicPhoto(p) {
    return { id: p.id, name: p.name, time: p.time, v: p.version, w: p.width, h: p.height, fav: this.isFavorite(p), raw: p.source === "raw" };
  }

  /** Photos de la session, la plus récente en premier. */
  list() {
    return [...this.photos.values()].sort((a, b) => b.time - a.time).map((p) => this.publicPhoto(p));
  }

  /** Liste texte des favoris de la session, prête pour Lightroom Classic. */
  favoritesExport() {
    const names = [...this.photos.values()].filter((p) => this.isFavorite(p)).sort((a, b) => a.time - b.time).map((p) => p.name);
    return [
      `Trame Live — favoris (${names.length})`,
      `Dossier : ${this.folder}`,
      `Exporté le : ${new Date().toLocaleString("fr-FR")}`,
      "",
      "Un nom par ligne :",
      ...names,
      "",
      "Pour Lightroom Classic (Bibliothèque → Filtre Texte → Nom de fichier → « Contient » ; coller la ligne ci-dessous) :",
      names.join(" "),
      "",
    ].join("\n");
  }
}

module.exports = { Session, FAV_FILE };
