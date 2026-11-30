/* ==========================================================================
   Trame Live — application de bureau (Electron)
   - Fenêtre de contrôle : QR code, adresse, PIN, dossier, session.
   - Icône dans la barre de menus (Mac) / zone de notification (Windows).
   - À la fermeture : arrêt du serveur et suppression du cache d'aperçus.
   ========================================================================== */
const { app, BrowserWindow, Tray, Menu, dialog, ipcMain, shell, nativeImage, clipboard } = require("electron");
const path = require("path");
const fs = require("fs");
const QRCode = require("qrcode");
const { TrameLive, countExisting } = require("../core");

app.setName("Trame Live");
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const ASSETS = path.join(__dirname, "..", "..", "build");
const CONFIG_FILE = () => path.join(app.getPath("userData"), "config.json");
const THEME_DIR = () => path.join(app.getPath("userData"), "theme");   // thème personnalisé (facultatif)

let win = null, tray = null, live = null, quitting = false;
let config = { folder: null, port: 8000, address: null };

/* ---------- Réglages enregistrés ---------- */
function loadConfig() {
  try { config = { ...config, ...JSON.parse(fs.readFileSync(CONFIG_FILE(), "utf8")) }; } catch {}
}
function saveConfig() {
  try { fs.mkdirSync(path.dirname(CONFIG_FILE()), { recursive: true }); fs.writeFileSync(CONFIG_FILE(), JSON.stringify(config, null, 2)); } catch {}
}

/* ---------- Choix du dossier et de la session ---------- */
async function askFolder(parent) {
  const r = await dialog.showOpenDialog(parent || null, {
    title: "Dossier où Imaging Edge enregistre les photos",
    message: "Choisissez le dossier où Imaging Edge Desktop enregistre les photos",
    buttonLabel: "Surveiller ce dossier",
    defaultPath: config.folder || app.getPath("pictures"),
    properties: ["openDirectory", "createDirectory"],
  });
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
}

/** Si le dossier contient déjà des photos : nouvelle session ou tout afficher ? */
async function askSessionMode(folder, parent) {
  const n = countExisting(folder);
  if (!n) return false;
  const r = await dialog.showMessageBox(parent || null, {
    type: "question",
    title: "Trame Live",
    message: `Ce dossier contient déjà ${n} photo${n > 1 ? "s" : ""}.`,
    detail: "« Nouvelle session » n'affiche que les photos prises à partir de maintenant.",
    buttons: ["Nouvelle session", "Tout afficher"],
    defaultId: 0,
    cancelId: 0,
  });
  return r.response === 1;
}

/* ---------- Informations envoyées à la fenêtre ---------- */
async function info() {
  if (!live) return null;
  const i = live.info();
  const chosen = i.addresses.find((a) => a.address === config.address) || i.addresses[0];
  const url = chosen ? chosen.url : i.url;
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 440, color: { dark: "#000000", light: "#ffffff" }, errorCorrectionLevel: "M" });
  return { ...i, url, qr, address: chosen ? chosen.address : null, platform: process.platform };
}
let pushTimer = null;
function pushInfo() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    const i = await info();
    if (win && !win.isDestroyed() && i) win.webContents.send("info", i);
    updateTray(i);
  }, 80);
}

/* ---------- Démarrage du serveur ---------- */
async function startLive(folder, includeExisting) {
  live = new TrameLive({ folder, includeExisting, port: config.port || 8000, themeDirs: [THEME_DIR()], log: (...a) => console.log("[Trame Live]", ...a) });
  live.on("change", pushInfo);
  try {
    await live.start();
  } catch (e) {
    dialog.showErrorBox("Trame Live", `Impossible de démarrer le serveur : ${e.message}`);
    app.quit();
  }
}

/* ---------- Fenêtre de contrôle ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 400, height: 780, minWidth: 360, minHeight: 640,
    title: "Trame Live",
    backgroundColor: "#000000",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    autoHideMenuBar: true,
    show: false,
    icon: path.join(ASSETS, "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, "ui", "control.html"));
  win.once("ready-to-show", () => win.show());
  // fermer la fenêtre = quitter l'app (arrêt du serveur et nettoyage)
  win.on("close", () => { if (!quitting) app.quit(); });
  // liens externes : navigateur par défaut
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
}

/* ---------- Icône de la barre de menus / zone de notification ---------- */
function updateTray(i) {
  if (!tray) return;
  tray.setToolTip(i ? `Trame Live · ${i.count} photo${i.count > 1 ? "s" : ""} · ${i.url}` : "Trame Live");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: i ? `${i.count} photo${i.count > 1 ? "s" : ""} · ${i.clients} écran${i.clients > 1 ? "s" : ""}` : "Trame Live", enabled: false },
    { label: i ? i.url : "", enabled: false },
    { type: "separator" },
    { label: "Afficher la fenêtre", click: () => { if (win) { win.show(); win.focus(); } } },
    { label: "Ouvrir l'affichage dans le navigateur", click: async () => { const x = await info(); if (x) shell.openExternal(x.url); } },
    { label: "Copier l'adresse", click: async () => { const x = await info(); if (x) clipboard.writeText(x.url); } },
    { type: "separator" },
    { label: "Quitter Trame Live", click: () => app.quit() },
  ]));
}
function createTray() {
  const file = path.join(ASSETS, process.platform === "darwin" ? "trayTemplate.png" : "tray.png");
  const img = nativeImage.createFromPath(file);
  if (process.platform === "darwin") img.setTemplateImage(true);
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
  tray.on("click", () => { if (win) { win.show(); win.focus(); } });
  updateTray(null);
}

/* ---------- Actions de la fenêtre ---------- */
ipcMain.handle("info", () => info());
ipcMain.handle("open-browser", async () => { const i = await info(); if (i) shell.openExternal(i.url); });
ipcMain.handle("copy-url", async () => { const i = await info(); if (i) clipboard.writeText(i.url); return true; });
ipcMain.handle("set-address", (_e, address) => { config.address = address; saveConfig(); pushInfo(); });
ipcMain.handle("set-pin", (_e, enabled) => { live.setPin(!!enabled); pushInfo(); });
ipcMain.handle("new-session", async () => {
  const r = await dialog.showMessageBox(win, { type: "question", message: "Démarrer une nouvelle session ?", detail: "Les écrans repartent d'une page vide. Les photos et les favoris déjà enregistrés ne sont pas supprimés.", buttons: ["Nouvelle session", "Annuler"], defaultId: 0, cancelId: 1 });
  if (r.response === 0) await live.newSession({ includeExisting: false });
  pushInfo();
});
ipcMain.handle("change-folder", async () => {
  const folder = await askFolder(win);
  if (!folder) return;
  const includeExisting = await askSessionMode(folder, win);
  config.folder = folder; saveConfig();
  await live.newSession({ folder, includeExisting });
  pushInfo();
});
ipcMain.handle("open-folder", () => { if (config.folder) shell.openPath(config.folder); });
ipcMain.handle("export-favs", async () => {
  const r = await dialog.showSaveDialog(win, { title: "Exporter les favoris", defaultPath: path.join(config.folder || app.getPath("desktop"), "Trame Live - favoris.txt"), filters: [{ name: "Texte", extensions: ["txt"] }] });
  if (!r.canceled && r.filePath) { fs.writeFileSync(r.filePath, live.favoritesExport()); shell.showItemInFolder(r.filePath); }
});
ipcMain.handle("open-theme", () => {
  // crée un thème personnalisé modifiable (copie du thème par défaut) et ouvre son dossier
  const dir = THEME_DIR();
  if (!fs.existsSync(path.join(dir, "theme.json"))) {
    fs.mkdirSync(dir, { recursive: true });
    const def = path.join(__dirname, "..", "..", "theme");
    for (const f of fs.readdirSync(def)) fs.copyFileSync(path.join(def, f), path.join(dir, f));
  }
  shell.openPath(dir);
});
ipcMain.handle("quit", () => app.quit());

/* ---------- Cycle de vie ---------- */
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

app.whenReady().then(async () => {
  loadConfig();
  if (process.platform === "darwin" && app.dock) app.dock.setIcon(path.join(ASSETS, "icon.png"));
  // premier lancement (ou dossier introuvable) : on demande le dossier à surveiller
  if (!config.folder || !fs.existsSync(config.folder)) {
    const folder = await askFolder();
    if (!folder) { app.quit(); return; }
    config.folder = folder; saveConfig();
  }
  const includeExisting = await askSessionMode(config.folder);
  await startLive(config.folder, includeExisting);
  createTray();
  createWindow();
  pushInfo();
});

// arrêt propre : serveur coupé et cache vidé avant de quitter
app.on("before-quit", (e) => {
  if (quitting) return;
  quitting = true;
  if (!live) return;
  e.preventDefault();
  live.stop().finally(() => { live = null; app.exit(0); });
});
app.on("window-all-closed", () => app.quit());
