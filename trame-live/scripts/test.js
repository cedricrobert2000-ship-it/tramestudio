#!/usr/bin/env node
/* ==========================================================================
   Test automatique de Trame Live (sans appareil photo) : npm test
   Vérifie : détection, délai d'affichage, JPEG / RAW seul / RAW+JPEG,
   écriture lente, orientation, favoris (fichier + export), PIN,
   « nouvelle session », originaux intacts et cache vidé à l'arrêt.
   ========================================================================== */
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const sharp = require("sharp");
const { TrameLive } = require("../src/core");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "trame-live-test-"));
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? "  ✓" : "  ✗"} ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hash = (f) => crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex");

function request(port, method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: p, headers: { "content-type": "application/json", ...headers } }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c)); res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

/** Client SSE minimal : enregistre l'heure de réception de chaque événement. */
function sse(port, headers = {}) {
  const events = [];
  const req = http.get({ host: "127.0.0.1", port, path: "/events", headers }, (res) => {
    let buf = "";
    res.on("data", (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = /event: (\w+)/.exec(block), data = /data: (.*)/.exec(block);
        if (ev) events.push({ type: ev[1], data: data ? JSON.parse(data[1]) : null, at: Date.now() });
      }
    });
  });
  return { events, close: () => req.destroy(), wait: async (pred, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { const e = events.find(pred); if (e) return e; await sleep(25); } return null; } };
}

(async () => {
  const folder = path.join(tmp, "shooting");
  fs.mkdirSync(folder);
  // une photo déjà présente avant le lancement
  fs.copyFileSync(path.join(__dirname, "exemples", "exemple-01.jpg"), path.join(folder, "DSC00001.JPG"));

  console.log("\n1. Démarrage en « nouvelle session »");
  const live = new TrameLive({ folder, includeExisting: false, port: 8790, log: () => {} });
  await live.start();
  const port = live.port;
  ok(live.info().count === 0, "la photo déjà présente n'est pas affichée");
  ok(live.info().addresses.length >= 0 && /^http:\/\//.test(live.info().url), `adresse affichée : ${live.info().url}`);
  const page = await request(port, "GET", "/");
  ok(page.status === 200 && /Trame Live/.test(page.body), "la page web est servie");

  const client = sse(port);
  ok(!!(await client.wait((e) => e.type === "reset")), "un écran se connecte au flux temps réel");

  console.log("\n2. Arrivée de photos (simulation Imaging Edge)");
  const sim = (extra) => execFileSync(process.execPath, [path.join(__dirname, "simulate.js"), folder, "--intervalle", "0", ...extra], { stdio: "ignore" });

  // JPEG seul
  // délai mesuré à partir de l'écriture du fichier (comme lorsqu'Imaging Edge l'enregistre)
  const written = (name) => fs.statSync(path.join(folder, name)).mtimeMs;
  sim(["--nombre", "1", "--mode", "jpeg"]);
  let ev = await client.wait((e) => e.type === "add" && e.data.name === "DSC00002");
  ok(!!ev, "JPEG détecté et poussé aux écrans");
  if (ev) { const d = Math.round(ev.at - written("DSC00002.JPG")); ok(d < 2000, `délai fichier → écran : ${d} ms (objectif < 2 s)`); }

  // RAW seul (.ARW sans JPEG) : aperçu embarqué
  sim(["--nombre", "1", "--mode", "raw"]);
  ev = await client.wait((e) => e.type === "add" && e.data.name === "DSC00003");
  ok(!!ev && ev.data.raw === true, "RAW seul : aperçu extrait du .ARW");
  if (ev) { const d = Math.round(ev.at - written("DSC00003.ARW")); ok(d < 2500, `délai RAW seul : ${d} ms (dont ${700} ms d'attente d'un éventuel JPEG)`); }

  // RAW + JPEG : une seule photo, aperçu depuis le JPEG
  sim(["--nombre", "1", "--mode", "raw+jpeg"]);
  ev = await client.wait((e) => (e.type === "add" || e.type === "update") && e.data.name === "DSC00004" && !e.data.raw);
  ok(!!ev, "RAW + JPEG regroupés, aperçu tiré du JPEG");
  ok(client.events.filter((e) => e.type === "add" && e.data.name === "DSC00004").length === 1, "une seule vignette pour la paire RAW + JPEG");

  // écriture lente (fichier copié en plusieurs fois) + photo verticale (orientation EXIF 6)
  sim(["--nombre", "4", "--mode", "jpeg", "--lent"]);
  ev = await client.wait((e) => e.type === "add" && e.data.name === "DSC00008", 15000);
  ok(!!ev, "écriture lente : la photo n'apparaît qu'une fois complète");
  const vertical = client.events.find((e) => e.type === "add" && e.data.name === "DSC00008");
  ok(vertical && vertical.data.h > vertical.data.w, "orientation EXIF corrigée (photo verticale affichée debout)");

  const img = await request(port, "GET", `/p/${ev.data.id}.jpg?v=1`);
  const meta = img.status === 200 ? await sharp(img.body).metadata() : {};
  ok(img.status === 200 && Math.max(meta.width, meta.height) <= 2000, `aperçu servi : ${meta.width}×${meta.height}, ${(img.body.length / 1024).toFixed(0)} Ko`);
  const th = await request(port, "GET", `/t/${ev.data.id}.jpg?v=1`);
  ok(th.status === 200, "vignette de galerie servie");

  console.log("\n3. Favoris");
  const client2 = sse(port);
  await client2.wait((e) => e.type === "reset");
  const fav = await request(port, "POST", "/api/fav", { id: "dsc00002", fav: true });
  ok(fav.status === 200, "favori ajouté depuis un écran");
  ok(!!(await client2.wait((e) => e.type === "fav" && e.data.id === "dsc00002" && e.data.fav)), "favori synchronisé sur l'autre écran");
  const favFile = path.join(folder, "Trame Live - favoris.json");
  ok(fs.existsSync(favFile) && JSON.parse(fs.readFileSync(favFile)).favoris.includes("DSC00002"), "favoris enregistrés dans le dossier de session (JSON)");
  const exp = await request(port, "GET", "/api/favoris.txt");
  ok(exp.status === 200 && /DSC00002/.test(exp.body.toString()), "export de la liste des favoris (.txt pour Lightroom)");
  const bad = await request(port, "GET", "/p/..%2F..%2Fetc%2Fpasswd.jpg");
  ok(bad.status === 404, "chemins non autorisés refusés");

  console.log("\n4. Code PIN");
  const pin = live.setPin(true);
  const denied = await request(port, "GET", "/api/state");
  ok(denied.status === 401, "sans code : accès refusé");
  const wrong = await request(port, "POST", "/api/pin", { pin: pin === "0000" ? "1111" : "0000" });
  ok(wrong.status === 401, "mauvais code refusé");
  const good = await request(port, "POST", "/api/pin", { pin });
  const cookie = (good.headers["set-cookie"] || [""])[0].split(";")[0];
  ok(good.status === 200 && cookie.startsWith("tl="), "bon code accepté");
  const allowed = await request(port, "GET", "/api/state", null, { cookie });
  ok(allowed.status === 200 && JSON.parse(allowed.body).count === 7, "avec le code : accès à la session (7 photos)");
  live.setPin(false);

  console.log("\n5. Nouvelle session et mode « tout afficher »");
  const client3 = sse(port);
  await client3.wait((e) => e.type === "reset");
  await live.newSession({ includeExisting: true });
  await sleep(2500);
  ok(live.info().count === 8, `« tout afficher » : ${live.info().count} photos (dont celle présente au départ)`);
  ok(client3.events.filter((e) => e.type === "reset").length >= 2, "les écrans sont remis à jour automatiquement");

  console.log("\n6. Arrêt");
  const originals = fs.readdirSync(folder).filter((f) => /\.(jpg|arw)$/i.test(f));
  const before = Object.fromEntries(originals.map((f) => [f, hash(path.join(folder, f))]));
  const cacheDir = live.cacheDir;
  client.close(); client2.close(); client3.close();
  await live.stop();
  ok(!fs.existsSync(cacheDir), "cache d'aperçus supprimé à la fermeture");
  ok(originals.every((f) => hash(path.join(folder, f)) === before[f]), `fichiers originaux intacts (${originals.length} fichiers)`);
  const extra = fs.readdirSync(folder).filter((f) => !/\.(jpg|arw)$/i.test(f));
  ok(extra.length === 1 && extra[0] === "Trame Live - favoris.json", "seul le fichier des favoris a été ajouté au dossier");

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failures ? `\n${failures} test(s) en échec.\n` : "\nTous les tests sont passés.\n");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
