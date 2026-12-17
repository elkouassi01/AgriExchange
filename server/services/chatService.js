// Envoi d'un message de la messagerie, quelle que soit son origine (socket, API, WhatsApp).
// Pour un couple acheteur/vendeur issu d'un contact payé, le message est aussi relayé sur
// le WhatsApp du destinataire, et le premier message du vendeur rend le contact « établi ».
const { normalizePhone, formatRelayText } = require('../utils/contactRules');

let emitter = () => {};
// Branché par server.js sur Socket.IO : (rooms, event, payload) => io.to(rooms).emit(event, payload)
const setEmitter = (fn) => { emitter = fn; };

const defaultDeps = () => ({
  messageRepo: require('../repositories/mysqlMessageRepository'),
  contactRequestRepo: require('../repositories/mysqlContactRequestRepository'),
  relayLinkRepo: require('../repositories/mysqlRelayLinkRepository'),
  userRepo: require('../repositories/mysqlUserRepository'),
  relayEnqueue: (phone, text) => require('./whatsappRelay').relayQueue.enqueue(phone, text),
  emit: (rooms, evt, payload) => emitter(rooms, evt, payload),
  notifyInApp: (userId, subject, message) =>
    require('../utils/notificationService').sendNotification(userId, {}, subject, message, { channels: ['inapp'] }),
  waitForRelay: false,
});

const labelFor = (user, contact) => {
  if (user.id === contact.seller_id && user.fermeNom) return user.fermeNom;
  return String(user.nom || 'VivriMarket').trim().split(/\s+/)[0];
};

const relay = async ({ senderId, receiverId, texte, contact }, deps) => {
  const [sender, recipient] = await Promise.all([
    deps.userRepo.findUserById(senderId),
    deps.userRepo.findUserById(receiverId),
  ]);
  const phone = recipient && normalizePhone(recipient.contact);
  if (!sender || !phone) return;
  const text = formatRelayText({ produitNom: contact.product_nom || 'votre échange', senderLabel: labelFor(sender, contact), texte });
  const { success, id } = await deps.relayEnqueue(phone, text);
  if (success && id) await deps.relayLinkRepo.save(id, contact.id, recipient.id);
};

const send = async ({ senderId, receiverId, texte, produitId = null, via = 'platform' }, deps = defaultDeps()) => {
  const message = await deps.messageRepo.sendMessage({ senderId, receiverId, texte, produitId });
  deps.emit([senderId, receiverId], 'new_message', message);

  const contact = await deps.contactRequestRepo.findOpenBetween(senderId, receiverId);
  if (!contact) return message;

  if (senderId === contact.seller_id) {
    try {
      const established = await deps.contactRequestRepo.markEstablished(contact.seller_id, contact.buyer_id, via);
      if (established > 0) {
        await deps.notifyInApp(contact.buyer_id, 'Le vendeur a répondu',
          `Le vendeur vous a répondu au sujet de ${contact.product_nom || 'votre demande'}.`)
          .catch(() => {});
      }
    } catch (err) {
      console.error('[Chat] Passage du contact en « établi » :', err.message);
    }
  }

  const relaying = relay({ senderId, receiverId, texte, contact }, deps)
    .catch((err) => console.error('[Chat] Relais WhatsApp :', err.message));
  if (deps.waitForRelay) await relaying;
  return message;
};

module.exports = { send, setEmitter };
