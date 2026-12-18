// Tâches de fond lancées au démarrage du serveur.
// La tâche des échéances de contact (pénalités à 72 h, remboursements) est indépendante de
// WhatsApp : elle doit tourner même si WhatsApp est désactivé (WHATSAPP_ENABLED=false).

const defaultDeps = () => {
  const whatsapp = require('./whatsappClient');
  return {
    initWhatsApp: whatsapp.getClient,
    // Relance le processus si WhatsApp reste bloqué (ni prêt ni QR) — voir whatsappWatchdog.js
    startWhatsAppWatchdog: () => require('./whatsappWatchdog').startWhatsAppWatchdog({
      getState: () => ({ ready: whatsapp.isWhatsAppReady(), qr: whatsapp.hasPendingQr() }),
      shutdown: whatsapp.shutdownWhatsApp,
    }),
    startContactRequestCron: require('../routes/contactRequests').startContactRequestCron,
  };
};

const startBackgroundJobs = ({ whatsappEnabled }, deps = defaultDeps()) => {
  if (whatsappEnabled) {
    deps.initWhatsApp();
    deps.startWhatsAppWatchdog();
  }
  deps.startContactRequestCron();
};

module.exports = { startBackgroundJobs };
