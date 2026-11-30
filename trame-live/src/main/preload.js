/* Pont sécurisé entre la fenêtre de contrôle et l'application. */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("trame", {
  info: () => ipcRenderer.invoke("info"),
  onInfo: (fn) => ipcRenderer.on("info", (_e, data) => fn(data)),
  openBrowser: () => ipcRenderer.invoke("open-browser"),
  copyUrl: () => ipcRenderer.invoke("copy-url"),
  setAddress: (a) => ipcRenderer.invoke("set-address", a),
  setPin: (on) => ipcRenderer.invoke("set-pin", on),
  newSession: () => ipcRenderer.invoke("new-session"),
  changeFolder: () => ipcRenderer.invoke("change-folder"),
  openFolder: () => ipcRenderer.invoke("open-folder"),
  exportFavs: () => ipcRenderer.invoke("export-favs"),
  openTheme: () => ipcRenderer.invoke("open-theme"),
  quit: () => ipcRenderer.invoke("quit"),
});
