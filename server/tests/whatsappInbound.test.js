const test = require('node:test');
const assert = require('node:assert/strict');
const { handleIncoming } = require('../services/whatsappInbound');

const SELLER = { id: 'seller', contact: '+212 779 440 961' };
const BUYER = { id: 'buyer', contact: '+2250707070707' };
const C_LATEST = { id: 'cr-latest', seller_id: 'seller', buyer_id: 'buyer', product_id: 'p2', status: 'pending' };
const C_QUOTED = { id: 'cr-quoted', seller_id: 'seller', buyer_id: 'buyer2', product_id: 'p1', status: 'responded' };

const msg = (over = {}) => ({
  from: '212779440961@c.us', fromMe: false, isStatus: false, type: 'chat', body: 'Oui disponible',
  hasQuotedMsg: false, getQuotedMessage: async () => null,
  getContact: async () => ({ number: '212779440961' }),
  ...over,
});

const setup = ({ users = { '212779440961': SELLER, '2250707070707': BUYER }, latest = C_LATEST, links = {}, contacts = { 'cr-quoted': C_QUOTED, 'cr-latest': C_LATEST } } = {}) => {
  const calls = { sent: [], enqueued: [] };
  const deps = {
    userRepo: { findUserByNormalizedContact: async (d) => users[d] || null },
    relayLinkRepo: { find: async (id) => links[id] || null },
    contactRequestRepo: { findLatestOpenForUser: async () => latest, findById: async (id) => contacts[id] || null },
    chatSend: async (m) => { calls.sent.push(m); return { id: 'm' }; },
    relayEnqueue: async (phone, text) => { calls.enqueued.push({ phone, text }); return { success: true, id: 'x' }; },
  };
  return { deps, calls };
};

test('groupes, statuts et messages envoyés par VivriMarket sont ignorés', async () => {
  for (const over of [{ from: '123@g.us' }, { fromMe: true }, { isStatus: true }, { from: 'status@broadcast' }]) {
    const { deps, calls } = setup();
    const r = await handleIncoming(msg(over), deps);
    assert.equal(r.routed, false);
    assert.equal(calls.sent.length + calls.enqueued.length, 0);
  }
});

test('expéditeur identifié par @lid : numéro pris dans le contact WhatsApp', async () => {
  const { deps, calls } = setup();
  const r = await handleIncoming(msg({ from: '98765432101234@lid' }), deps);
  assert.equal(r.routed, true);
  assert.equal(calls.sent[0].senderId, 'seller');
});

test('numéro inconnu : rien', async () => {
  const { deps, calls } = setup({ users: {} });
  assert.deepEqual(await handleIncoming(msg(), deps), { routed: false, reason: 'unknown_sender' });
  assert.equal(calls.sent.length + calls.enqueued.length, 0);
});

test('média : réponse explicative, rien de relayé', async () => {
  const { deps, calls } = setup();
  const r = await handleIncoming(msg({ type: 'image', body: '' }), deps);
  assert.deepEqual(r, { routed: false, reason: 'unsupported_type' });
  assert.deepEqual(calls.enqueued, [{ phone: '212779440961', text: 'Seuls les messages texte sont transmis sur VivriMarket.' }]);
  assert.equal(calls.sent.length, 0);
});

test('réponse citée : va au contact du message cité', async () => {
  const { deps, calls } = setup({ links: { WA1: { contact_request_id: 'cr-quoted', recipient_user_id: 'seller' } } });
  await handleIncoming(msg({ hasQuotedMsg: true, getQuotedMessage: async () => ({ id: { _serialized: 'WA1' } }) }), deps);
  assert.deepEqual(calls.sent[0], { senderId: 'seller', receiverId: 'buyer2', texte: 'Oui disponible', produitId: 'p1', via: 'whatsapp' });
});

test('citation d\'un message destiné à quelqu\'un d\'autre : ignorée, contact le plus récent', async () => {
  const { deps, calls } = setup({ links: { WA1: { contact_request_id: 'cr-quoted', recipient_user_id: 'someone-else' } } });
  await handleIncoming(msg({ hasQuotedMsg: true, getQuotedMessage: async () => ({ id: { _serialized: 'WA1' } }) }), deps);
  assert.equal(calls.sent[0].receiverId, 'buyer');
  assert.equal(calls.sent[0].produitId, 'p2');
});

test('sans citation : contact le plus récent ; l\'acheteur écrit au vendeur', async () => {
  const { deps, calls } = setup();
  await handleIncoming(msg({ from: '2250707070707@c.us', getContact: async () => ({ number: '2250707070707' }), body: 'Toujours dispo ?' }), deps);
  assert.deepEqual(calls.sent[0], { senderId: 'buyer', receiverId: 'seller', texte: 'Toujours dispo ?', produitId: 'p2', via: 'whatsapp' });
});

test('aucun contact ouvert : rien', async () => {
  const { deps, calls } = setup({ latest: null });
  assert.deepEqual(await handleIncoming(msg(), deps), { routed: false, reason: 'no_open_contact' });
  assert.equal(calls.sent.length, 0);
});

test('texte tronqué à 2000 caractères, texte vide ignoré', async () => {
  const { deps, calls } = setup();
  await handleIncoming(msg({ body: 'a'.repeat(2500) }), deps);
  assert.equal(calls.sent[0].texte.length, 2000);
  const empty = await handleIncoming(msg({ body: '   ' }), deps);
  assert.deepEqual(empty, { routed: false, reason: 'empty' });
  assert.equal(calls.sent.length, 1);
});
