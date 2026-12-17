// Messages WhatsApp reçus par le numéro VivriMarket : une réponse d'un acheteur ou d'un
// vendeur d'un contact payé est ramenée dans la conversation de la plateforme.
//
// Règle d'or : ne jamais relayer à la mauvaise personne. Une citation désigne sa conversation ;
// sans citation, on ne relaie que si l'expéditeur n'a qu'un seul interlocuteur récent.
const { normalizePhone, RELAY_MAX_LENGTH } = require('../utils/contactRules');

const MEDIA_NOTICE = 'Seuls les messages texte sont transmis sur VivriMarket.';
const AMBIGUOUS_NOTICE = 'Vous avez plusieurs conversations en cours sur VivriMarket : ' +
  'touchez « Répondre » sur le message auquel vous répondez.';
const CLOSED_NOTICE = 'Cette conversation est close sur VivriMarket.';
const RECENT_DAYS = 30;

const defaultDeps = () => ({
  userRepo: require('../repositories/mysqlUserRepository'),
  relayLinkRepo: require('../repositories/mysqlRelayLinkRepository'),
  contactRequestRepo: require('../repositories/mysqlContactRequestRepository'),
  resolveLidPhone: (from) => require('../utils/whatsappClient').getPhoneForLid(from),
  chatSend: (m) => require('./chatService').send(m),
  relayEnqueue: (phone, text) => require('./whatsappRelay').relayQueue.enqueue(phone, text),
});

const isIgnored = (msg) =>
  msg.fromMe || msg.isStatus || !msg.from || msg.from === 'status@broadcast' || msg.from.endsWith('@g.us');

// WhatsApp désigne de plus en plus l'expéditeur par un identifiant interne (…@lid) :
// le vrai numéro est celui du contact, ou à défaut celui que WhatsApp associe à cet identifiant.
const findSender = async (msg, deps) => {
  let digits = null;
  try {
    const contact = await msg.getContact();
    digits = normalizePhone(contact && contact.number);
  } catch (_) { /* on essaie les autres sources */ }
  if (!digits && msg.from.endsWith('@c.us')) digits = normalizePhone(msg.from);

  let users = digits ? await deps.userRepo.findUsersByNormalizedContact(digits) : [];
  if (!users.length && msg.from.endsWith('@lid') && deps.resolveLidPhone) {
    const resolved = normalizePhone(await deps.resolveLidPhone(msg.from).catch(() => null));
    if (resolved) {
      digits = resolved;
      users = await deps.userRepo.findUsersByNormalizedContact(digits);
    }
  }
  return { digits, users };
};

// { contact, senderId } | { stop: reason } | null (pas de citation exploitable : message non cité)
const fromQuote = async (msg, userIds, digits, deps) => {
  if (!msg.hasQuotedMsg) return null;
  let link;
  try {
    const quoted = await msg.getQuotedMessage();
    const id = quoted && quoted.id && quoted.id._serialized;
    link = id ? await deps.relayLinkRepo.find(id) : null;
  } catch (_) {
    return null;
  }
  if (!link) return null; // citation d'un message non relayé (notification…) : comme sans citation
  if (!userIds.includes(link.recipient_user_id)) return { stop: 'quoted_unusable' };
  const contact = await deps.contactRequestRepo.findById(link.contact_request_id);
  if (!contact || contact.status === 'refunded') {
    await deps.relayEnqueue(digits, CLOSED_NOTICE);
    return { stop: 'quoted_unusable' };
  }
  return { contact, senderId: link.recipient_user_id };
};

const fromRecent = async (userIds, digits, deps) => {
  const rows = await deps.contactRequestRepo.listRecentOpenForUsers(userIds, RECENT_DAYS);
  const pairs = new Map(); // "moi|lui" → contact le plus récent (rows triées du plus récent au plus ancien)
  for (const row of rows) {
    const senderId = userIds.includes(row.seller_id) ? row.seller_id : row.buyer_id;
    const otherId = senderId === row.seller_id ? row.buyer_id : row.seller_id;
    if (!otherId) continue;
    const key = `${senderId}|${otherId}`;
    if (!pairs.has(key)) pairs.set(key, { contact: row, senderId });
  }
  if (pairs.size === 0) return { stop: 'no_open_contact' };
  if (pairs.size > 1) {
    await deps.relayEnqueue(digits, AMBIGUOUS_NOTICE);
    return { stop: 'ambiguous' };
  }
  return pairs.values().next().value;
};

const handleIncoming = async (msg, deps = defaultDeps()) => {
  if (isIgnored(msg)) return { routed: false, reason: 'ignored' };

  const { digits, users } = await findSender(msg, deps);
  if (!users.length) return { routed: false, reason: 'unknown_sender' };
  const userIds = users.map((u) => u.id);

  const target = (await fromQuote(msg, userIds, digits, deps)) || (await fromRecent(userIds, digits, deps));
  if (target.stop) return { routed: false, reason: target.stop };
  const { contact, senderId } = target;
  const receiverId = senderId === contact.seller_id ? contact.buyer_id : contact.seller_id;

  if (msg.type !== 'chat') {
    await deps.relayEnqueue(digits, MEDIA_NOTICE);
    return { routed: false, reason: 'unsupported_type' };
  }

  const texte = String(msg.body || '').trim().slice(0, RELAY_MAX_LENGTH);
  if (!texte) return { routed: false, reason: 'empty' };

  await deps.chatSend({ senderId, receiverId, texte, produitId: contact.product_id, via: 'whatsapp' });
  return { routed: true };
};

module.exports = { handleIncoming };
