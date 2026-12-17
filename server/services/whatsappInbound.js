// Messages WhatsApp reçus par le numéro VivriMarket : une réponse d'un acheteur ou d'un
// vendeur d'un contact payé est ramenée dans la conversation de la plateforme.
const { normalizePhone, RELAY_MAX_LENGTH } = require('../utils/contactRules');

const MEDIA_NOTICE = 'Seuls les messages texte sont transmis sur VivriMarket.';

const defaultDeps = () => ({
  userRepo: require('../repositories/mysqlUserRepository'),
  relayLinkRepo: require('../repositories/mysqlRelayLinkRepository'),
  contactRequestRepo: require('../repositories/mysqlContactRequestRepository'),
  chatSend: (m) => require('./chatService').send(m),
  relayEnqueue: (phone, text) => require('./whatsappRelay').relayQueue.enqueue(phone, text),
});

const isIgnored = (msg) =>
  msg.fromMe || msg.isStatus || !msg.from || msg.from === 'status@broadcast' || msg.from.endsWith('@g.us');

// WhatsApp désigne de plus en plus l'expéditeur par un identifiant interne (…@lid) :
// le vrai numéro est celui du contact. Sans lui, la réponse d'un vendeur serait perdue.
const senderDigits = async (msg) => {
  try {
    const contact = await msg.getContact();
    const fromContact = normalizePhone(contact && contact.number);
    if (fromContact) return fromContact;
  } catch (_) { /* on retombe sur l'adresse de l'expéditeur */ }
  return msg.from.endsWith('@c.us') ? normalizePhone(msg.from) : null;
};

const contactForQuote = async (msg, user, deps) => {
  if (!msg.hasQuotedMsg) return null;
  try {
    const quoted = await msg.getQuotedMessage();
    const id = quoted && quoted.id && quoted.id._serialized;
    const link = id && await deps.relayLinkRepo.find(id);
    // Le message cité doit avoir été relayé à CET utilisateur, sinon on l'ignore
    if (!link || link.recipient_user_id !== user.id) return null;
    const contact = await deps.contactRequestRepo.findById(link.contact_request_id);
    return contact && contact.status !== 'refunded' ? contact : null;
  } catch (_) {
    return null;
  }
};

const handleIncoming = async (msg, deps = defaultDeps()) => {
  if (isIgnored(msg)) return { routed: false, reason: 'ignored' };

  const digits = await senderDigits(msg);
  const user = digits && await deps.userRepo.findUserByNormalizedContact(digits);
  if (!user) return { routed: false, reason: 'unknown_sender' };

  const contact = (await contactForQuote(msg, user, deps)) || (await deps.contactRequestRepo.findLatestOpenForUser(user.id));
  const otherId = contact && (user.id === contact.seller_id ? contact.buyer_id : contact.seller_id);
  if (!contact || !otherId) return { routed: false, reason: 'no_open_contact' };

  if (msg.type !== 'chat') {
    await deps.relayEnqueue(digits, MEDIA_NOTICE);
    return { routed: false, reason: 'unsupported_type' };
  }

  const texte = String(msg.body || '').trim().slice(0, RELAY_MAX_LENGTH);
  if (!texte) return { routed: false, reason: 'empty' };

  await deps.chatSend({ senderId: user.id, receiverId: otherId, texte, produitId: contact.product_id, via: 'whatsapp' });
  return { routed: true };
};

module.exports = { handleIncoming };
