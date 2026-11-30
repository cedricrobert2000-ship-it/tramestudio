#!/usr/bin/env node
/* ==========================================================================
   Lance le serveur Trame Live sans l'interface Electron (tests, dépannage).
     npm run serveur -- <dossier> [--tout] [--port 8000] [--pin]
   ========================================================================== */
const path = require("path");
const { TrameLive } = require("../src/core");

const args = process.argv.slice(2);
const folder = args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a));
if (!folder) { console.log("Usage : npm run serveur -- <dossier> [--tout] [--port 8000] [--pin]"); process.exit(1); }
const portArg = args.indexOf("--port");

(async () => {
  const live = new TrameLive({
    folder: path.resolve(folder),
    includeExisting: args.includes("--tout"),
    port: portArg >= 0 ? Number(args[portArg + 1]) : 8000,
  });
  await live.start();
  if (args.includes("--pin")) live.setPin(true);
  const info = live.info();
  console.log(`\n  Ouvrez sur les écrans du studio : ${info.url}`);
  for (const a of info.addresses.slice(1)) console.log(`  (autre réseau : ${a.url} — ${a.name})`);
  if (info.pin) console.log(`  Code PIN : ${info.pin}`);
  console.log("  Ctrl+C pour arrêter.\n");
  const quit = async () => { await live.stop(); process.exit(0); };
  process.on("SIGINT", quit);
  process.on("SIGTERM", quit);
})();
