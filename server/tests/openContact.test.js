const test = require('node:test');
const assert = require('node:assert/strict');
const { openContactFromPayment } = require('../services/contactService');

const NOW = new Date('2026-12-17T10:00:00Z');
const PRODUCT = { id: 'p1', nom: 'Tomates', sellerId: 'seller', vendeur: { contact: '+225 01 02 03 04 05', fermeNom: 'Ferme Awa' } };

const setup = ({ payment = { transaction_id: 'TX', product_id: 'p1', status: 'paid', amount: 150, buyer_user_id: 'buyer', buyer_phone: '+2250707070707', buyer_email: null, buyer_name: null }, created = true, buyer = { id: 'buyer', contact: '+2250707070707', compteLeger: false }, buyerCreated = false } = {}) => {
  const calls = { insert: [], chat: [], notify: [] };
  const deps = {
    paymentRepo: { findByTransactionId: async () => payment },
    productRepo: { findProductById: async () => PRODUCT },
    contactRequestRepo: { insertIfAbsent: async (d) => { calls.insert.push(d); return { created, id: 'cr1' }; } },
    findOrCreateBuyer: async () => ({ user: buyer, created: buyerCreated }),
    chatSend: async (m) => { calls.chat.push(m); return { id: 'm1' }; },
    notifyByPhone: async (phone, subject, message) => { calls.notify.push({ phone, subject, message }); },
    now: () => NOW,
  };
  return { deps, calls };
};

test('paiement absent ou non payé : rien', async () => {
  const { deps, calls } = setup({ payment: { status: 'pending' } });
  assert.deepEqual(await openContactFromPayment('TX', deps), { created: false, contactRequestId: null });
  deps.paymentRepo.findByTransactionId = async () => null;
  assert.deepEqual(await openContactFromPayment('TX', deps), { created: false, contactRequestId: null });
  assert.equal(calls.insert.length + calls.chat.length + calls.notify.length, 0);
});

test('premier appel : contact à 72 h, message d\'ouverture, notifications', async () => {
  const { deps, calls } = setup();
  const r = await openContactFromPayment('TX', deps);
  assert.deepEqual(r, { created: true, contactRequestId: 'cr1' });
  assert.equal(calls.insert[0].amount, 150);
  assert.equal(calls.insert[0].buyerId, 'buyer');
  assert.equal(calls.insert[0].sellerId, 'seller');
  // Échéance calculée par la base (même horloge que NOW() dans la tâche horaire), pas en JS
  assert.equal(calls.insert[0].delayHours, 72);
  assert.equal(calls.insert[0].expiresAt, undefined);
  assert.equal(calls.chat.length, 1);
  assert.equal(calls.chat[0].senderId, 'buyer');
  assert.equal(calls.chat[0].receiverId, 'seller');
  assert.equal(calls.chat[0].produitId, 'p1');
  assert.ok(calls.chat[0].texte.includes('Bonjour, je suis intéressé(e) par *Tomates*'));
  const toBuyer = calls.notify.find((n) => n.phone === '+2250707070707');
  const toSeller = calls.notify.find((n) => n.phone === PRODUCT.vendeur.contact);
  assert.ok(toBuyer.message.includes('72 heures'));
  assert.ok(toSeller.message.includes('72 heures'));
  assert.ok(toSeller.message.includes('165 FCFA'));
  assert.ok(!toSeller.message.includes('0707070707'), 'le numéro de l\'acheteur ne doit pas être donné par la plateforme');
});

test('contact déjà créé (webhook et /check simultanés) : aucun message en double', async () => {
  const { deps, calls } = setup({ created: false });
  assert.deepEqual(await openContactFromPayment('TX', deps), { created: false, contactRequestId: 'cr1' });
  assert.equal(calls.chat.length, 0);
  assert.equal(calls.notify.length, 0);
});

test('compte léger tout juste créé : l\'acheteur apprend à l\'activer', async () => {
  const { deps, calls } = setup({ buyer: { id: 'buyer', contact: '+2250707070707', compteLeger: true }, buyerCreated: true });
  await openContactFromPayment('TX', deps);
  assert.ok(calls.notify.find((n) => n.phone === '+2250707070707').message.includes('Mot de passe oublié'));
});

test('acheteur = vendeur : rien', async () => {
  const { deps, calls } = setup({ buyer: { id: 'seller', contact: '+225 01 02 03 04 05' } });
  assert.deepEqual(await openContactFromPayment('TX', deps), { created: false, contactRequestId: null });
  assert.equal(calls.insert.length, 0);
});

test('l\'échec du message d\'ouverture ne défait pas le contact', async () => {
  const { deps } = setup();
  deps.chatSend = async () => { throw new Error('socket down'); };
  assert.deepEqual(await openContactFromPayment('TX', deps), { created: true, contactRequestId: 'cr1' });
});
