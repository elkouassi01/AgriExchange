// File d'envoi WhatsApp du relais de conversation : un envoi à la fois, espacés, avec
// nouvelles tentatives. Seul point d'envoi du relais : passer à l'API WhatsApp Business
// (Meta) reviendra à remplacer sendWhatsApp ici.

const createRelayQueue = ({
  sendWhatsApp,
  minIntervalMs = 1500,
  retries = 3,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = () => Date.now(),
}) => {
  let chain = Promise.resolve();
  let lastAttemptAt = -Infinity;

  const attempt = async (phoneDigits, text) => {
    const wait = lastAttemptAt + minIntervalMs - now();
    if (wait > 0) await sleep(wait);
    lastAttemptAt = now();
    try {
      return (await sendWhatsApp(phoneDigits, text)) || {};
    } catch (err) {
      return { success: false, error: err.message };
    }
  };

  const deliver = async (phoneDigits, text) => {
    for (let i = 0; i < retries; i++) {
      const res = await attempt(phoneDigits, text);
      if (res.success) return { success: true, id: res.id || null };
    }
    console.warn(`[WhatsApp relais] Échec après ${retries} essais vers …${String(phoneDigits).slice(-4)}`);
    return { success: false, id: null };
  };

  const enqueue = (phoneDigits, text) => {
    const result = chain.then(() => deliver(phoneDigits, text));
    chain = result.catch(() => {});
    return result;
  };

  return { enqueue };
};

// Instance utilisée par l'application (chargement paresseux du client WhatsApp)
let defaultQueue = null;
const relayQueue = {
  enqueue: (phoneDigits, text) => {
    if (!defaultQueue) {
      defaultQueue = createRelayQueue({ sendWhatsApp: require('../utils/whatsappClient').sendWhatsApp });
    }
    return defaultQueue.enqueue(phoneDigits, text);
  },
};

module.exports = { createRelayQueue, relayQueue };
