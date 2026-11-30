/* Fenêtre de contrôle : affiche l'état reçu de l'application et relaie les actions. */
(() => {
  const $ = (s) => document.querySelector(s);
  const api = window.trame;
  let last = null;

  const render = (i) => {
    if (!i) return;
    last = i;
    document.body.classList.toggle("mac", i.platform === "darwin");
    $("[data-qr]").src = i.qr;
    $("[data-url]").textContent = i.url.replace(/^http:\/\//, "");
    const sel = $("[data-address]");
    sel.hidden = i.addresses.length < 2;
    sel.innerHTML = i.addresses.map((a) => `<option value="${a.address}"${a.address === i.address ? " selected" : ""}>${a.name} · ${a.address}</option>`).join("");
    $("[data-pin-toggle]").checked = !!i.pin;
    $("[data-pin]").hidden = !i.pin;
    $("[data-pin]").textContent = i.pin || "";
    $("[data-count]").textContent = i.count;
    $("[data-favs]").textContent = i.favCount;
    $("[data-clients]").textContent = i.clients;
    $("[data-folder]").textContent = i.folder;
    $("[data-folder]").title = i.folder;
    const status = $("[data-status]");
    status.classList.toggle("is-ok", i.addresses.length > 0);
    $("[data-status-label]").textContent = i.addresses.length ? "En ligne" : "Pas de réseau";
    $("[data-tip]").textContent = !i.addresses.length
      ? "Aucun réseau détecté : connectez l'ordinateur au Wi-Fi du studio."
      : i.clients === 0
        ? (i.platform === "win32"
          ? "Aucun écran connecté ? Si Windows a demandé l'accès au réseau, cochez « Réseaux privés ». Vérifiez que l'écran est sur le même Wi-Fi."
          : "Aucun écran connecté ? Si macOS a demandé « accepter les connexions entrantes », répondez Autoriser. Vérifiez que l'écran est sur le même Wi-Fi.")
        : "";
  };

  api.onInfo(render);
  api.info().then(render);

  $("[data-url]").addEventListener("click", async () => { await api.copyUrl(); const b = $("[data-url]"); b.classList.add("is-copied"); setTimeout(() => b.classList.remove("is-copied"), 1500); });
  $("[data-address]").addEventListener("change", (e) => api.setAddress(e.target.value));
  $("[data-pin-toggle]").addEventListener("change", (e) => api.setPin(e.target.checked));
  $("[data-open]").addEventListener("click", () => api.openBrowser());
  $("[data-new]").addEventListener("click", () => api.newSession());
  $("[data-change]").addEventListener("click", () => api.changeFolder());
  $("[data-export]").addEventListener("click", () => api.exportFavs());
  $("[data-folder]").addEventListener("click", () => api.openFolder());
  $("[data-theme]").addEventListener("click", () => api.openTheme());
  $("[data-quit]").addEventListener("click", () => api.quit());
})();
