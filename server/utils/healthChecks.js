// Contrôles de santé interrogés par la surveillance externe (UptimeRobot).
// Réponse minimale (un statut), aucun détail interne : ces routes sont publiques.

const ok = (status = 'OK') => ({ httpStatus: 200, body: { status } });
const down = (status = 'DOWN') => ({ httpStatus: 503, body: { status } });

// Base de données : une requête triviale, abandonnée au-delà de timeoutMs
const checkDatabase = async ({ ping, timeoutMs = 3000 }) => {
  let timer;
  try {
    await Promise.race([
      Promise.resolve().then(ping),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); }),
    ]);
    return ok();
  } catch (_) {
    return down();
  } finally {
    clearTimeout(timer);
  }
};

// WhatsApp : connecté, bloqué, ou en attente d'un QR à scanner (action humaine)
const checkWhatsApp = ({ enabled, ready, qr }) => {
  if (!enabled) return ok('DISABLED');
  if (ready) return ok();
  return down(qr ? 'QR_REQUIRED' : 'DOWN');
};

module.exports = { checkDatabase, checkWhatsApp };
