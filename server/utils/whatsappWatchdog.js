// Surveillance de WhatsApp : si le client n'est ni prêt ni en attente de QR pendant 5 minutes
// (cas observé après un redémarrage du serveur : blocage silencieux, sans erreur), on redémarre
// le processus — PM2 le relance et WhatsApp repart de sa session enregistrée.
// Garde-fou : au plus 3 redémarrages par heure, puis on abandonne en le signalant.
const fs = require('fs');
const os = require('os');
const path = require('path');

const GRACE_MS = 5 * 60 * 1000;
const WINDOW_MS = 60 * 60 * 1000;
const MAX_RESTARTS = 3;

const createWatchdog = ({
  getState, restart, store, now = () => Date.now(), log = console.error,
  graceMs = GRACE_MS, windowMs = WINDOW_MS, maxRestarts = MAX_RESTARTS,
}) => {
  let stuckSince = now(); // au démarrage, WhatsApp n'est pas encore prêt
  let gaveUp = false;

  const check = () => {
    const t = now();
    const { ready, qr } = getState();
    if (ready || qr) {
      stuckSince = null;
      gaveUp = false;
      return 'ok';
    }
    if (stuckSince === null) stuckSince = t;
    if (t - stuckSince < graceMs) return 'waiting';

    const recent = store.read().filter((at) => t - at < windowMs);
    if (recent.length >= maxRestarts) {
      if (!gaveUp) {
        log(`[WhatsApp] Surveillance : abandon après ${maxRestarts} redémarrages en 1 h — WhatsApp reste hors service, ` +
          'intervention nécessaire (voir CLAUDE.md, reconnexion par code d\'association).');
        gaveUp = true;
      }
      return 'gave_up';
    }
    store.write([...recent, t]);
    log(`[WhatsApp] Surveillance : ni prêt ni QR depuis ${Math.round((t - stuckSince) / 60000)} min — redémarrage du processus`);
    restart();
    return 'restart';
  };

  return { check };
};

// Historique des redémarrages conservé entre deux processus (effacé au redémarrage du serveur)
const fileStore = (file = path.join(os.tmpdir(), 'vivrimarket-whatsapp-watchdog.json')) => ({
  read: () => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return []; }
  },
  write: (history) => {
    try { fs.writeFileSync(file, JSON.stringify(history)); } catch (_) { /* best effort */ }
  },
});

// Branché par server.js quand WhatsApp est activé
const startWhatsAppWatchdog = ({ getState, shutdown = async () => {}, intervalMs = 60 * 1000 }) => {
  const watchdog = createWatchdog({
    getState,
    store: fileStore(),
    // Fermer Chrome proprement d'abord (sinon il verrouille la session au redémarrage),
    // puis code de sortie ≠ 0 : PM2 relance l'application
    restart: () => {
      shutdown().catch(() => {}).finally(() => process.exit(1));
    },
  });
  const timer = setInterval(watchdog.check, intervalMs);
  timer.unref();
  return watchdog;
};

module.exports = { createWatchdog, startWhatsAppWatchdog };
