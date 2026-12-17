const test = require('node:test');
const assert = require('node:assert/strict');
const { send } = require('../services/chatService');

const USERS = {
  seller: { id: 'seller', nom: 'Kouadio Jean', fermeNom: 'Ferme du Lac', contact: '+225 01 02 03 04 05' },
  buyer: { id: 'buyer', nom: 'Awa Koné', fermeNom: null, contact: '+2250707070707' },
  other: { id: 'other', nom: 'Zé', contact: '+2250808080808' },
};
const CONTACT = { id: 'cr1', seller_id: 'seller', buyer_id: 'buyer', status: 'pending', product_nom: 'Tomates' };

const setup = ({ contact = CONTACT, established = 1, enqueue } = {}) => {
  const calls = { saved: [], emitted: [], established: [], enqueued: [], links: [], inApp: [] };
  const deps = {
    messageRepo: { sendMessage: async (m) => { calls.saved.push(m); return { id: 'm1', ...m }; } },
    contactRequestRepo: {
      findOpenBetween: async () => contact,
      markEstablished: async (s, b, via) => { calls.established.push({ s, b, via }); return established; },
    },
    relayLinkRepo: { save: async (...a) => { calls.links.push(a); } },
    userRepo: { findUserById: async (id) => USERS[id] || null },
    relayEnqueue: enqueue || (async (phone, text) => { calls.enqueued.push({ phone, text }); return { success: true, id: 'wa1' }; }),
    emit: (rooms, evt, payload) => calls.emitted.push({ rooms, evt, payload }),
    notifyInApp: async (userId, subject, message) => { calls.inApp.push({ userId, subject, message }); },
    waitForRelay: true,
  };
  return { deps, calls };
};

test('sans contact payé : message enregistré et émis, pas de WhatsApp', async () => {
  const { deps, calls } = setup({ contact: null });
  const msg = await send({ senderId: 'buyer', receiverId: 'other', texte: 'Salut' }, deps);
  assert.equal(msg.id, 'm1');
  assert.equal(calls.saved.length, 1);
  assert.deepEqual(calls.emitted[0].rooms, ['buyer', 'other']);
  assert.equal(calls.emitted[0].evt, 'new_message');
  assert.equal(calls.enqueued.length, 0);
});

test('premier message du vendeur : contact établi, acheteur prévenu une fois', async () => {
  const { deps, calls } = setup();
  await send({ senderId: 'seller', receiverId: 'buyer', texte: 'Oui, disponible' }, deps);
  assert.deepEqual(calls.established, [{ s: 'seller', b: 'buyer', via: 'platform' }]);
  assert.equal(calls.inApp.length, 1);
  assert.equal(calls.inApp[0].userId, 'buyer');
});

test('vendeur déjà établi (markEstablished renvoie 0) : pas de nouvelle notification', async () => {
  const { deps, calls } = setup({ contact: { ...CONTACT, status: 'responded' }, established: 0 });
  await send({ senderId: 'seller', receiverId: 'buyer', texte: 'Encore moi' }, deps);
  assert.equal(calls.inApp.length, 0);
});

test('message de l\'acheteur : ne rend pas le contact établi', async () => {
  const { deps, calls } = setup();
  await send({ senderId: 'buyer', receiverId: 'seller', texte: 'Allô ?' }, deps);
  assert.equal(calls.established.length, 0);
});

test('relais WhatsApp : bon destinataire, bon format, aucun numéro dans le texte', async () => {
  const { deps, calls } = setup();
  await send({ senderId: 'seller', receiverId: 'buyer', texte: 'Livraison demain', via: 'whatsapp' }, deps);
  assert.equal(calls.enqueued.length, 1);
  assert.equal(calls.enqueued[0].phone, '2250707070707');
  assert.equal(calls.enqueued[0].text, '*VivriMarket · Tomates* — Ferme du Lac:\nLivraison demain\n\n_Répondez à ce message pour lui répondre._');
  assert.ok(!/0102030405|01 02 03/.test(calls.enqueued[0].text));
  assert.deepEqual(calls.links, [['wa1', 'cr1', 'buyer']]);
  assert.deepEqual(calls.established, [{ s: 'seller', b: 'buyer', via: 'whatsapp' }]);
});

test('acheteur affiché par son prénom', async () => {
  const { deps, calls } = setup();
  await send({ senderId: 'buyer', receiverId: 'seller', texte: 'Bonjour' }, deps);
  assert.ok(calls.enqueued[0].text.startsWith('*VivriMarket · Tomates* — Awa:'));
  assert.equal(calls.enqueued[0].phone, '2250102030405');
});

test('WhatsApp en échec ou qui plante : le message est quand même renvoyé', async () => {
  for (const enqueue of [async () => ({ success: false, id: null }), async () => { throw new Error('down'); }]) {
    const { deps, calls } = setup({ enqueue });
    const msg = await send({ senderId: 'buyer', receiverId: 'seller', texte: 'x' }, deps);
    assert.equal(msg.id, 'm1');
    assert.equal(calls.links.length, 0);
  }
});
