# Trame Live

Affiche chaque photo du shooting en direct sur tous les écrans du studio (TV, iPad, téléphones), **sans Internet et sans rien installer** sur ces écrans : un navigateur sur le même Wi-Fi suffit.

Sony A7V → USB-C → Imaging Edge Desktop (enregistre les photos dans un dossier) → **Trame Live** surveille ce dossier → les écrans affichent la photo en 1 à 2 secondes.

---

## 1. Installation

### Mac
1. Téléchargez **`Trame Live-1.0.0-arm64.dmg`** (Mac Apple Silicon : M1, M2, M3, M4) ou **`-x64.dmg`** (ancien Mac Intel). Voir « Fabriquer l'app » plus bas.
2. Ouvrez le .dmg et glissez **Trame Live** dans **Applications**.
3. Premier lancement : **clic droit sur l'app → Ouvrir → Ouvrir** (l'app n'est pas signée par Apple).
   Sur macOS 15 : si rien ne s'ouvre, allez dans **Réglages Système → Confidentialité et sécurité** et cliquez **« Ouvrir quand même »**.
4. Quand macOS demande **« Accepter les connexions réseau entrantes ? »** → **Autoriser**. Indispensable pour que les autres écrans voient les photos.

### Windows
1. Lancez **`Trame Live Setup 1.0.0.exe`** et suivez l'installation (Windows demande une autorisation administrateur : elle sert à ouvrir le pare-feu pour Trame Live, sur les réseaux privés uniquement).
2. Si Windows affiche « Windows a protégé votre ordinateur » : **Informations complémentaires → Exécuter quand même**.
3. Si Windows demande l'accès au réseau : cochez **Réseaux privés** → Autoriser.

---

## 2. Le jour du shooting

1. **Branchez l'A7V** en USB-C et lancez **Imaging Edge Desktop** (Remote). Notez le dossier d'enregistrement (réglages d'Imaging Edge). Conseil : réglez l'appareil en **RAW + JPEG**.
2. **Lancez Trame Live.** Au premier lancement, choisissez ce dossier : il est retenu pour les fois suivantes.
   - Si le dossier contient déjà des photos : **Nouvelle session** (seules les nouvelles photos s'affichent) ou **Tout afficher**.
3. La fenêtre affiche un **QR code** et une **adresse** (ex. `192.168.1.20:8000`).
   - **iPad / téléphone** : scannez le QR code avec l'appareil photo.
   - **TV du studio** : ouvrez l'adresse dans le navigateur de l'ordinateur relié à la TV, choisissez **Live** et cliquez sur le bouton plein écran.
   - Tous les écrans doivent être **sur le même Wi-Fi** que l'ordinateur.
4. **Shootez** : chaque photo apparaît sur tous les écrans.
5. **Pendant la séance**
   - **Live** : dernière photo en plein écran (la barre se masque seule ; touchez l'écran pour la faire revenir).
   - **Galerie** : toutes les photos de la session ; touchez une photo pour l'agrandir, glissez pour passer à la suivante (flèches ← → au clavier, Échap pour fermer).
   - **❤️** : le client met ses favoris ; ils apparaissent instantanément sur tous les écrans. Le bouton ❤️ de la barre filtre les favoris.
   - **Code** : « Protéger par un code » affiche un code à 4 chiffres à donner au client ; les écrans déjà ouverts le redemandent.
6. **Après la séance** : « Exporter les favoris » crée un fichier texte avec les noms des photos.
   Dans **Lightroom Classic** : Bibliothèque → barre de filtres **Texte** → **Nom de fichier** → **Contient** → collez la dernière ligne du fichier. Les favoris sont aussi enregistrés dans le dossier du shooting : `Trame Live - favoris.json`.
7. **Quittez** Trame Live (fenêtre fermée ou menu de l'icône) : le serveur s'arrête et les aperçus temporaires sont effacés. **Vos fichiers originaux ne sont jamais modifiés.**

---

## 3. Problèmes courants

| Problème | Solution |
|---|---|
| L'iPad / le téléphone n'ouvre pas la page | Vérifiez qu'il est sur **le même Wi-Fi** que l'ordinateur (pas en 4G/5G, pas sur un Wi-Fi « invité »). Essayez de taper l'adresse à la main. |
| Toujours rien | **Mac** : Réglages Système → Réseau → Coupe-feu → Options → Trame Live doit être sur « Autoriser ». **Windows** : Pare-feu → Autoriser une application → cochez « Trame Live » en Privé. |
| Plusieurs réseaux (Wi-Fi + Ethernet, VPN) | Sous l'adresse, un menu permet de choisir le bon réseau ; le QR code suit. Coupez le VPN pendant la séance. |
| Wi-Fi du studio qui isole les appareils (« isolation client ») | Utilisez un autre réseau ou le partage de connexion de l'ordinateur. |
| Les photos n'apparaissent pas | Vérifiez le dossier affiché dans Trame Live = dossier d'enregistrement d'Imaging Edge. « Changer de dossier » si besoin. |
| Une photo en HEIF (.HIF) n'apparaît pas | Réglez l'appareil en **JPEG** ou **RAW + JPEG** (le HEIF n'est pas pris en charge). |
| Le Wi-Fi coupe | Rien à faire : les écrans affichent « Reconnexion… » et reprennent seuls. |
| La TV se met en veille | Désactivez la veille de l'écran / de l'ordinateur pendant la séance. |
| « Trame Live est endommagée » (Mac) | Dans le Terminal : `xattr -cr "/Applications/Trame Live.app"` puis relancez. |

---

## 4. Logo et couleurs

Dans la fenêtre, cliquez **« Logo et couleurs »** : un dossier s'ouvre avec
- `theme.json` : nom du studio et couleurs (`fond`, `texte`, `secondaire`, `accent`, `favori`) ;
- `logo.svg` : remplacez-le par votre logo (SVG ou PNG transparent ; si vous changez le nom du fichier, mettez-le dans `"logo"`).

Rechargez la page sur les écrans pour voir le changement. Aucune reconstruction de l'app n'est nécessaire.

---

## 5. Pour les développeurs

Prérequis : Node.js 20 ou plus.

```bash
cd trame-live
npm install
npm start                    # lance l'app (fenêtre + serveur)
npm test                     # test automatique complet (sans appareil photo)
npm run serveur -- ~/Desktop/Test        # serveur seul, sans fenêtre
npm run simulation -- ~/Desktop/Test     # simule l'arrivée de photos (RAW+JPEG)
npm run simulation -- ~/Desktop/Test --mode raw --intervalle 2 --lent   # RAW seuls, écriture lente
```

### Fabriquer l'app

**Méthode simple (recommandée)** : GitHub fabrique les deux versions automatiquement.
Onglet **Actions** du dépôt → **« Trame Live – build »** → **Run workflow**. Après ~10 min, téléchargez les fichiers `.dmg` et `.exe` en bas de la page du build (section *Artifacts*).

**À la main** (chaque version se fabrique sur son propre système) :

```bash
# sur un Mac
npm install && npm run build:mac       # → dist/Trame Live-1.0.0-arm64.dmg et -x64.dmg
# sur un PC Windows
npm install && npm run build:win       # → dist/Trame Live Setup 1.0.0.exe
```

### Architecture

```
src/core/      cœur indépendant d'Electron
  watcher.js   surveillance du dossier (chokidar), regroupement RAW + JPEG, attente d'écriture complète
  previews.js  aperçus 2000 px / vignettes 480 px (sharp), aperçu embarqué des .ARW (lecture TIFF, exiftool en secours)
  session.js   photos de la session, favoris (JSON dans le dossier), export Lightroom
  server.js    serveur HTTP local, temps réel (Server-Sent Events), PIN, API favoris
  network.js   choix de l'adresse IP locale (plusieurs cartes réseau)
src/web/       page des écrans (Live, Galerie, vue agrandie), sans dépendance externe
src/main/      application Electron : fenêtre de contrôle, icône barre de menus, réglages
theme/         logo et couleurs par défaut
scripts/       simulation, test automatique, serveur seul, génération des icônes
```

Les aperçus sont créés dans un dossier temporaire du système, supprimé à la fermeture. Le seul fichier écrit dans le dossier du shooting est `Trame Live - favoris.json`.
