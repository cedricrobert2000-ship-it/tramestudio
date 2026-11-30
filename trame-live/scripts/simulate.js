#!/usr/bin/env node
/* ==========================================================================
   Mode test : simule l'arrivée de photos comme le ferait Imaging Edge Desktop.

   Utilisation :
     npm run simulation -- <dossier> [options]
     node scripts/simulate.js ~/Desktop/Shooting-test --intervalle 3

   Options :
     --intervalle <s>   secondes entre deux photos (défaut : 4)
     --nombre <n>       nombre de photos (défaut : 12)
     --mode <m>         "raw+jpeg" (défaut) · "jpeg" · "raw"  (raw = .ARW seuls)
     --lent             écrit chaque fichier en plusieurs fois (comme un transfert USB)

   Les RAW générés sont de faux .ARW (structure TIFF Sony avec aperçu JPEG embarqué
   et orientation) : suffisant pour tester l'extraction d'aperçu, pas pour Lightroom.
   ========================================================================== */
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const VALUE_FLAGS = new Set(["--intervalle", "--nombre", "--mode"]);
const folder = args.find((a, i) => !a.startsWith("--") && !VALUE_FLAGS.has(args[i - 1]));
if (!folder) {
  console.log("Usage : npm run simulation -- <dossier> [--intervalle 4] [--nombre 12] [--mode raw+jpeg|jpeg|raw] [--lent]");
  process.exit(1);
}
const interval = Number(opt("intervalle", 4)) * 1000;
const count = Number(opt("nombre", 12));
const mode = opt("mode", "raw+jpeg");
const slow = args.includes("--lent");

const SAMPLES = path.join(__dirname, "exemples");
const samples = fs.readdirSync(SAMPLES).filter((f) => /\.jpe?g$/i.test(f)).sort();

/** Construit un faux fichier .ARW : en-tête TIFF, IFD0 avec Orientation + aperçu JPEG embarqué. */
function fakeArw(jpeg, orientation) {
  const raw = Buffer.alloc(256 * 1024, 0x55);        // « données RAW » factices
  const entries = [
    [0x010f, 2, 5, 0],                                // Make = "SONY" (pointeur rempli plus bas)
    [0x0112, 3, 1, orientation],                      // Orientation
    [0x0201, 4, 1, 0],                                // JPEGInterchangeFormat (offset)
    [0x0202, 4, 1, jpeg.length],                      // JPEGInterchangeFormatLength
  ];
  const ifdSize = 2 + entries.length * 12 + 4;
  const makeOff = 8 + ifdSize;
  const jpegOff = makeOff + 8;
  entries[0][3] = makeOff;
  entries[2][3] = jpegOff;
  const head = Buffer.alloc(jpegOff);
  head.write("II", 0, "ascii"); head.writeUInt16LE(42, 2); head.writeUInt32LE(8, 4);
  head.writeUInt16LE(entries.length, 8);
  entries.forEach(([tag, type, n, val], i) => {
    const o = 10 + i * 12;
    head.writeUInt16LE(tag, o); head.writeUInt16LE(type, o + 2); head.writeUInt32LE(n, o + 4);
    if (type === 3) head.writeUInt16LE(val, o + 8); else head.writeUInt32LE(val, o + 8);
  });
  head.writeUInt32LE(0, 10 + entries.length * 12);    // pas d'IFD suivant
  head.write("SONY\0", makeOff, "ascii");
  return Buffer.concat([head, jpeg, raw]);
}

async function writeFile(target, data) {
  if (!slow) return fs.promises.writeFile(target, data);
  // écriture progressive, comme une copie USB : l'app doit attendre la fin
  const fh = await fs.promises.open(target, "w");
  const step = Math.ceil(data.length / 6);
  for (let o = 0; o < data.length; o += step) { await fh.write(data.subarray(o, o + step)); await new Promise((r) => setTimeout(r, 120)); }
  await fh.close();
}

(async () => {
  fs.mkdirSync(folder, { recursive: true });
  const start = Number(fs.readdirSync(folder).map((f) => /DSC(\d+)/i.exec(f)).filter(Boolean).map((m) => m[1]).sort().pop() || 0) + 1;
  console.log(`Simulation : ${count} photos (${mode}) dans ${path.resolve(folder)}, une toutes les ${interval / 1000} s${slow ? ", écriture lente" : ""}.`);
  for (let i = 0; i < count; i++) {
    const n = String(start + i).padStart(5, "0");
    const base = path.join(folder, `DSC${n}`);
    const src = path.join(SAMPLES, samples[i % samples.length]);
    // une photo sur cinq est « prise à la verticale » : l'appareil indique une rotation EXIF
    const orientation = i % 5 === 3 ? 6 : 1;
    let jpeg = await sharp(src).jpeg({ quality: 92 }).toBuffer();
    if (orientation !== 1) jpeg = await sharp(src).rotate(-90).withMetadata({ orientation }).jpeg({ quality: 92 }).toBuffer();
    if (mode === "raw" || mode === "raw+jpeg") {
      // aperçu embarqué du RAW : plus petit (comme sur un vrai Sony), sans orientation propre
      const preview = await sharp(src).rotate(orientation === 6 ? -90 : 0).resize(1616, 1616, { fit: "inside" }).jpeg({ quality: 85 }).toBuffer();
      await writeFile(`${base}.ARW`, fakeArw(preview, orientation));
    }
    if (mode === "jpeg" || mode === "raw+jpeg") {
      if (mode === "raw+jpeg") await new Promise((r) => setTimeout(r, 300));   // le JPEG arrive juste après le RAW
      await writeFile(`${base}.JPG`, jpeg);
    }
    console.log(`  + DSC${n}${mode === "raw" ? ".ARW" : mode === "jpeg" ? ".JPG" : ".ARW + .JPG"}${orientation !== 1 ? " (verticale)" : ""}`);
    if (i < count - 1) await new Promise((r) => setTimeout(r, interval));
  }
  console.log("Simulation terminée.");
})();
