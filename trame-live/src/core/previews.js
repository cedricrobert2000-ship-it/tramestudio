/* ==========================================================================
   Création des aperçus (jamais de modification des fichiers originaux).
   - JPEG / PNG / TIFF : redimensionné à ~2000 px, orientation EXIF corrigée.
   - RAW Sony .ARW : on récupère l'aperçu JPEG embarqué dans le RAW
     (lecture directe de la structure TIFF : instantané), avec exiftool en secours.
   Chaque photo produit deux fichiers dans le cache : grand aperçu + vignette.
   ========================================================================== */
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const sharp = require("sharp");

sharp.cache(false);          // pas de cache mémoire : les fichiers changent souvent
sharp.concurrency(2);

const PREVIEW_SIZE = 2000;   // côté long du grand aperçu (px)
const PREVIEW_QUALITY = 80;
const THUMB_SIZE = 480;      // vignettes de la galerie
const THUMB_QUALITY = 72;

/* ---------- Lecture minimale d'un fichier TIFF / ARW ---------- */
// Renvoie { orientation, jpegs: [{offset, length}] } en parcourant IFD0, IFD1 et les SubIFD.
function readTiff(buf) {
  if (buf.length < 16) return null;
  const order = buf.toString("ascii", 0, 2);
  if (order !== "II" && order !== "MM") return null;
  const le = order === "II";
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  if (u16(2) !== 42) return null;

  const result = { orientation: 1, jpegs: [] };
  const seen = new Set();
  const visit = (ifdOffset, depth, isRoot) => {
    if (!ifdOffset || ifdOffset + 2 > buf.length || seen.has(ifdOffset) || depth > 4) return;
    seen.add(ifdOffset);
    const count = u16(ifdOffset);
    let jpgOff = 0, jpgLen = 0;
    const subIfds = [];
    for (let i = 0; i < count; i++) {
      const e = ifdOffset + 2 + i * 12;
      if (e + 12 > buf.length) break;
      const tag = u16(e), type = u16(e + 2), n = u32(e + 4);
      const val = type === 3 ? u16(e + 8) : u32(e + 8);
      if (tag === 0x0112 && isRoot) result.orientation = val;          // Orientation (IFD0)
      else if (tag === 0x0201) jpgOff = val;                             // JPEGInterchangeFormat
      else if (tag === 0x0202) jpgLen = val;                             // JPEGInterchangeFormatLength
      else if (tag === 0x014a) {                                         // SubIFDs
        if (n === 1) subIfds.push(val);
        else for (let k = 0; k < n && val + k * 4 + 4 <= buf.length; k++) subIfds.push(u32(val + k * 4));
      }
    }
    if (jpgOff && jpgLen && jpgOff + jpgLen <= buf.length) result.jpegs.push({ offset: jpgOff, length: jpgLen });
    subIfds.forEach((o) => visit(o, depth + 1, false));
    const nextPos = ifdOffset + 2 + count * 12;
    if (nextPos + 4 <= buf.length) visit(u32(nextPos), depth + 1, false);  // IFD suivant (IFD1…)
  };
  visit(u32(4), 0, true);
  return result;
}

// rotation à appliquer selon la valeur EXIF Orientation
const ROTATION = { 3: 180, 6: 90, 8: 270 };

let exiftool = null;
function getExiftool() {
  if (exiftool === null) {
    try {
      // exiftool-vendored trouve seul son exécutable, y compris dans l'app empaquetée
      // (dossier app.asar.unpacked, voir "asarUnpack" dans package.json)
      const { ExifTool } = require("exiftool-vendored");
      exiftool = new ExifTool({ taskTimeoutMillis: 8000, maxProcs: 1 });
    } catch { exiftool = false; }
  }
  return exiftool || null;
}

async function endExiftool() {
  if (exiftool) { try { await exiftool.end(); } catch {} }
  exiftool = null;
}

/** Image source (Buffer ou chemin) + rotation, prête pour sharp, à partir d'un RAW .ARW. */
async function rawSource(file) {
  const buf = await fsp.readFile(file);
  const tiff = readTiff(buf);
  const rotate = tiff ? ROTATION[tiff.orientation] || 0 : 0;
  let best = null;
  if (tiff) {
    for (const j of tiff.jpegs) {
      const slice = buf.subarray(j.offset, j.offset + j.length);
      if (slice[0] !== 0xff || slice[1] !== 0xd8) continue;          // pas un JPEG
      if (!best || j.length > best.length) best = slice;
    }
  }
  // aperçu trop petit (vignette 160 px) ou introuvable : on demande à exiftool
  let width = 0;
  if (best) { try { width = (await sharp(best).metadata()).width || 0; } catch { best = null; } }
  if (!best || width < 1000) {
    const et = getExiftool();
    if (et) {
      for (const tag of ["JpgFromRaw", "PreviewImage"]) {
        try {
          const b = await et.extractBinaryTagToBuffer(tag, file);
          if (b && b.length > (best ? best.length : 0)) best = b;
        } catch {}
      }
    }
  }
  if (!best) throw new Error("Aucun aperçu JPEG dans ce RAW");
  return { input: best, rotate };
}

/** Le fichier JPEG est-il complet (marqueur de fin FFD9) ? */
async function jpegComplete(file) {
  const fh = await fsp.open(file, "r");
  try {
    const { size } = await fh.stat();
    if (size < 4) return false;
    const tail = Buffer.alloc(Math.min(size, 64 * 1024));
    await fh.read(tail, 0, tail.length, size - tail.length);
    // certains boîtiers ajoutent des octets après FFD9 : on cherche le marqueur près de la fin
    for (let i = tail.length - 2; i >= 0; i--) if (tail[i] === 0xff && tail[i + 1] === 0xd9) return true;
    return false;
  } finally { await fh.close(); }
}

/** Renommage avec nouvelles tentatives (Windows refuse si un navigateur lit encore le fichier). */
async function replace(from, to) {
  for (let i = 0; ; i++) {
    try { return await fsp.rename(from, to); }
    catch (e) { if (i >= 8 || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e; await new Promise((r) => setTimeout(r, 120)); }
  }
}

/**
 * Crée l'aperçu et la vignette d'une photo.
 * @returns {Promise<{width:number,height:number}>}
 */
async function makePreview(file, kind, previewPath, thumbPath) {
  let input = file, rotate = null;
  if (kind === "raw") ({ input, rotate } = await rawSource(file));
  const base = () => {
    const s = sharp(input, { failOn: "none" });
    return rotate === null ? s.rotate() : s.rotate(rotate);   // rotate() sans argument = orientation EXIF
  };
  const tmpP = previewPath + ".tmp", tmpT = thumbPath + ".tmp";
  const info = await base().resize({ width: PREVIEW_SIZE, height: PREVIEW_SIZE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: PREVIEW_QUALITY, progressive: true, mozjpeg: false }).toFile(tmpP);
  await base().resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: THUMB_QUALITY }).toFile(tmpT);
  // remplacement atomique : un navigateur ne lit jamais un fichier à moitié écrit
  await replace(tmpP, previewPath);
  await replace(tmpT, thumbPath);
  return { width: info.width, height: info.height };
}

module.exports = { makePreview, jpegComplete, endExiftool, readTiff };
