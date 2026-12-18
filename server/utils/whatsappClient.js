const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcodeTerminal = require('qrcode-terminal');
const qrcode = require('qrcode');
const { cleanupStaleBrowser, shutdownWithTimeout, isClientAlive, defaultSessionDir } = require('./whatsappLifecycle');

let client = null;
let isReady = false;
let lastQr = null; // chaîne QR brute la plus récente, effacée une fois connecté

const attachListeners = (c) => {
  c.on('qr', (qr) => {
    lastQr = qr;
    isReady = false;
    console.log('\n══════════════════════════════════════════');
    console.log('  Scannez ce QR code avec WhatsApp VivriMarket');
    console.log('  (ou depuis Admin → Paramètres → WhatsApp)');
    console.log('══════════════════════════════════════════\n');
    qrcodeTerminal.generate(qr, { small: true });
  });

  c.on('ready', () => {
    isReady = true;
    lastQr = null;
    console.log('WhatsApp VivriMarket connecté');
    // Trace la mort du navigateur : la surveillance relancera l'API au bout de 5 min
    if (c.pupBrowser && !c.pupBrowser.__vmWatched) {
      c.pupBrowser.__vmWatched = true;
      c.pupBrowser.on('disconnected', () => {
        if (client === c) console.warn('[WhatsApp] Chrome s\'est arrêté — WhatsApp hors service');
      });
      // Diagnostic : plantage (code de sortie) ou arrêt par un signal (et lequel) ?
      const proc = typeof c.pupBrowser.process === 'function' ? c.pupBrowser.process() : null;
      if (proc) {
        console.log(`[WhatsApp] Chrome pid ${proc.pid}`);
        proc.on('exit', (code, signal) => {
          console.warn(`[WhatsApp] Chrome (pid ${proc.pid}) terminé — code ${code}, signal ${signal}`);
        });
      }
    }
  });

  c.on('disconnected', (reason) => {
    isReady = false;
    console.warn('WhatsApp déconnecté:', reason);
  });

  c.on('message', async (msg) => {
    // Réponses des acheteurs et vendeurs d'un contact payé → conversation de la plateforme
    try {
      const { handleIncoming } = require('../services/whatsappInbound');
      const result = await handleIncoming(msg);
      if (!result.routed && result.reason !== 'ignored') {
        // Trace sans numéro complet : utile pour repérer une réponse de vendeur perdue (ex. @lid)
        const from = String(msg.from || '');
        console.warn(`[WhatsApp] Message non transmis (${result.reason}) de …${from.replace(/@.*/, '').slice(-4)}@${from.split('@')[1] || '?'}`);
      }
    } catch (err) {
      console.error('[WhatsApp] Message entrant :', err.message);
    }
  });
};

const getClient = () => {
  if (client) return client;

  client = new Client({
    authStrategy: new LocalAuth({ dataPath: '.wwebjs_auth' }),
    puppeteer: {
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    },
  });

  attachListeners(client);

  // Un Chrome laissé par un arrêt précédent verrouille la session : on le nettoie d'abord
  const starting = client;
  cleanupStaleBrowser({ sessionDir: defaultSessionDir() })
    .then(() => starting.initialize())
    .catch((err) => {
      console.error('WhatsApp init error:', err.message);
    });

  return client;
};

// Arrêt de l'API (PM2, déploiement, surveillance) : fermer Chrome proprement et vite,
// puis arrêter ce qui traînerait encore, pour que le prochain démarrage ne bloque pas.
const shutdownWhatsApp = async () => {
  const closing = client;
  client = null;
  isReady = false;
  lastQr = null;
  const result = await shutdownWithTimeout({ destroy: closing ? () => closing.destroy() : null });
  await cleanupStaleBrowser({ sessionDir: defaultSessionDir() });
  return result;
};

// Détruit la session en cours (si bloquée/déconnectée) et en redémarre une neuve,
// ce qui déclenche un nouveau QR code si la session sauvegardée n'est plus valide.
// Nécessaire car le client ne se reconnecte jamais tout seul après un 'disconnected'.
const reconnect = async () => {
  if (client) {
    try { await client.destroy(); } catch (_) { /* déjà mort, on continue */ }
  }
  client = null;
  isReady = false;
  lastQr = null;
  getClient();
};

// Retourne le QR courant sous forme d'image (data URL PNG), prête à afficher
// dans l'admin — jamais transmis à un service tiers, généré localement.
const getQrImage = async () => {
  if (!lastQr) return null;
  return qrcode.toDataURL(lastQr, { width: 280, margin: 1 });
};

const sendWhatsApp = async (phone, message) => {
  // Normalise le numéro : +225XXXXXXXX → 225XXXXXXXX@c.us
  const normalized = phone.replace(/\D/g, '');
  const chatId = `${normalized}@c.us`;

  if (!isWhatsAppReady()) {
    console.warn(`[WhatsApp] Client non prêt — message simulé vers ${phone}`);
    console.log(`[WhatsApp SIM] ${message}`);
    return { success: false, simulated: true };
  }

  try {
    const sent = await client.sendMessage(chatId, message);
    console.log(`[WhatsApp] ✓ Message envoyé à ${phone}`);
    // L'identifiant sert au relais : rattacher une réponse faite avec « Répondre » à sa conversation
    return { success: true, id: sent && sent.id ? sent.id._serialized : null };
  } catch (err) {
    console.error(`[WhatsApp] Erreur envoi ${phone}:`, err.message);
    return { success: false, error: err.message };
  }
};

// Prêt = connecté ET Chrome réellement vivant (sa mort n'est pas toujours signalée)
const isWhatsAppReady = () => isClientAlive({ ready: isReady, browser: client && client.pupBrowser });

// Un QR attend d'être scanné : l'état est connu, c'est à un humain d'agir (pas un blocage)
const hasPendingQr = () => lastQr !== null;

// Numéro de téléphone associé à un identifiant interne WhatsApp (…@lid), ou null
const getPhoneForLid = async (lid) => {
  if (!isWhatsAppReady() || typeof client.getContactLidAndPhone !== 'function') return null;
  const [entry] = await client.getContactLidAndPhone([lid]);
  return entry && entry.pn ? entry.pn : null;
};

module.exports = { getClient, sendWhatsApp, isWhatsAppReady, hasPendingQr, reconnect, getQrImage, getPhoneForLid, shutdownWhatsApp };
