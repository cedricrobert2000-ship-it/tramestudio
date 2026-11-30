#!/usr/bin/env node
/* Génère les icônes de l'app à partir de theme/logo.svg : npm run icones
   - build/icon.png              icône de l'app (Dock, menu Démarrer), 1024 px
   - build/trayTemplate.png(@2x) icône de la barre de menus Mac (noir, adaptée au mode sombre)
   - build/tray.png              icône de la zone de notification Windows */
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "build");
fs.mkdirSync(OUT, { recursive: true });
const svg = fs.readFileSync(path.join(ROOT, "theme", "logo.svg"), "utf8");
const colored = (color) => Buffer.from(svg.replace(/currentColor/g, color));

(async () => {
  // icône principale : logo blanc sur carré noir arrondi
  const size = 1024, logoW = 520;
  const logo = await sharp(colored("#ffffff"), { density: 600 }).resize(logoW).png().toBuffer();
  const lm = await sharp(logo).metadata();
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect x="100" y="100" width="824" height="824" rx="185" fill="#000"/></svg>`);
  await sharp(bg).composite([{ input: logo, left: Math.round((size - lm.width) / 2), top: Math.round((size - lm.height) / 2) }]).png().toFile(path.join(OUT, "icon.png"));

  // barre de menus Mac : image « template » noire sur fond transparent
  for (const [file, h] of [["trayTemplate.png", 16], ["trayTemplate@2x.png", 32]]) {
    await sharp(colored("#000000"), { density: 600 }).resize({ height: h }).png().toFile(path.join(OUT, file));
  }
  // zone de notification Windows : logo blanc sur fond transparent
  await sharp(colored("#ffffff"), { density: 600 }).resize({ height: 32 }).png().toFile(path.join(OUT, "tray.png"));
  console.log("Icônes générées dans build/");
})();
