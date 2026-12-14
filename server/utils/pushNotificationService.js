// Envoi de notifications push via le service Expo (https://exp.host) — aucun SDK
// requis, un simple POST HTTP suffit. Best-effort partout : une notif push qui
// échoue ne doit jamais faire échouer le flux métier qui l'a déclenchée (paiement,
// message, avis...), d'où l'absence de throw dans sendPushToUser.
const pushTokenRepo = require('../repositories/mysqlPushTokenRepository');

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

const isExpoPushToken = (token) => typeof token === 'string' && token.startsWith('ExponentPushToken');

// Envoie à tous les appareils enregistrés d'un utilisateur. `data` sert au tap sur
// la notif côté mobile pour naviguer vers le bon écran (voir NotificationRouter).
const sendPushToUser = async (userId, { title, body, data = {} }) => {
  if (!userId) return;
  try {
    const tokens = (await pushTokenRepo.getTokensForUser(userId)).filter(isExpoPushToken);
    if (!tokens.length) return;

    const messages = tokens.map((to) => ({ to, title, body, data, sound: 'default' }));
    const res = await fetch(EXPO_PUSH_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages),
    });
    const result = await res.json();

    // Purge les tokens que l'appareil a désinstallés/désenregistrés (best-effort,
    // ne bloque jamais l'appelant si ça échoue).
    const tickets = Array.isArray(result?.data) ? result.data : [];
    await Promise.all(
      tickets.map((ticket, i) =>
        ticket?.details?.error === 'DeviceNotRegistered'
          ? pushTokenRepo.removeToken(tokens[i]).catch(() => {})
          : Promise.resolve(),
      ),
    );
  } catch (err) {
    console.error('[Push] Erreur envoi:', err.message);
  }
};

// Diffuse la même notification à plusieurs utilisateurs (ex: tous les acheteurs
// intéressés par un vendeur) — chaque envoi reste indépendant et best-effort.
const sendPushToUsers = async (userIds, payload) => {
  await Promise.all(userIds.map((userId) => sendPushToUser(userId, payload)));
};

module.exports = { sendPushToUser, sendPushToUsers };
