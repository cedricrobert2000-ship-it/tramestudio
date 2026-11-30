/* ==========================================================================
   Détection de l'adresse IP locale à afficher (et du QR code).
   Plusieurs cartes réseau possibles : on classe les adresses pour proposer
   en premier celle du Wi-Fi / Ethernet du studio, et on écarte les cartes
   virtuelles (VPN, machines virtuelles, Docker…).
   ========================================================================== */
const os = require("os");

const VIRTUAL = /(vEthernet|virtualbox|vmware|vmnet|docker|br-|veth|utun|awdl|llw|bridge|tailscale|zerotier|wsl|hyper-v|loopback|npcap|vbox|tun|tap)/i;
const PREFERRED = /^(en0|en1|wi-?fi|wlan|wlp|eth0|ethernet|en)/i;

function isPrivate(ip) {
  return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}

/** Liste des adresses IPv4 candidates, la meilleure en premier. */
function listAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== "IPv4" && a.family !== 4) continue;
      if (a.internal || a.address.startsWith("169.254.")) continue; // boucle locale, adresse auto sans DHCP
      let score = 0;
      if (isPrivate(a.address)) score += 50;
      if (/^192\.168\./.test(a.address)) score += 10;       // box / routeur classique
      if (PREFERRED.test(name)) score += 20;
      if (VIRTUAL.test(name)) score -= 100;
      out.push({ name, address: a.address, score });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

module.exports = { listAddresses };
