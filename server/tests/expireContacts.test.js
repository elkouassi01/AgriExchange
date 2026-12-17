const test = require('node:test');
const assert = require('node:assert/strict');
const { processExpiredContacts } = require('../services/contactService');

const ROW = {
  id: 'cr1', seller_id: 'seller', buyer_id: 'buyer', seller_nom: 'Jean', seller_phone: '+2250102030405',
  buyer_phone: '+2250707070707', product_nom: 'Tomates', amount: 150, payment_amount: 150, created_at: new Date('2026-12-14T10:00:00Z'),
};

const setup = ({ rows = [ROW], sellerWrote = false, expireOk = true } = {}) => {
  const calls = { established: [], expired: [], notify: [] };
  const deps = {
    contactRequestRepo: {
      getExpiredPending: async () => rows,
      hasSellerMessageSince: async () => sellerWrote,
      markEstablished: async (s, b, via) => { calls.established.push({ s, b, via }); return 1; },
      expireWithPenalty: async (id, sellerId, penalty) => { calls.expired.push({ id, sellerId, penalty }); return expireOk; },
    },
    notifyByPhone: async (phone, subject, message) => { calls.notify.push({ phone, subject, message }); },
  };
  return { deps, calls };
};

test('le vendeur avait écrit (WhatsApp coupé) : contact établi, aucune pénalité', async () => {
  const { deps, calls } = setup({ sellerWrote: true });
  assert.deepEqual(await processExpiredContacts(deps), { expired: 0, rescued: 1 });
  assert.deepEqual(calls.established, [{ s: 'seller', b: 'buyer', via: 'platform' }]);
  assert.equal(calls.expired.length, 0);
  assert.equal(calls.notify.length, 0);
});

test('sans message du vendeur : pénalité de 165 FCFA pour 150, vendeur et acheteur prévenus', async () => {
  const { deps, calls } = setup();
  assert.deepEqual(await processExpiredContacts(deps), { expired: 1, rescued: 0 });
  assert.deepEqual(calls.expired, [{ id: 'cr1', sellerId: 'seller', penalty: 165 }]);
  const seller = calls.notify.find((n) => n.phone === ROW.seller_phone);
  const buyer = calls.notify.find((n) => n.phone === ROW.buyer_phone);
  assert.ok(seller.message.includes('72 heures'));
  assert.ok(seller.message.includes('165 FCFA'));
  assert.ok(seller.message.includes('suspendu'));
  assert.ok(buyer.message.includes('remboursé de 150 FCFA'));
});

test('déjà traité par un autre passage : aucune notification', async () => {
  const { deps, calls } = setup({ expireOk: false });
  assert.deepEqual(await processExpiredContacts(deps), { expired: 0, rescued: 0 });
  assert.equal(calls.notify.length, 0);
});

test('ancien contact sans montant : montant du paiement, sinon 300', async () => {
  let r = setup({ rows: [{ ...ROW, amount: null, payment_amount: 300 }] });
  await processExpiredContacts(r.deps);
  assert.equal(r.calls.expired[0].penalty, 330);
  r = setup({ rows: [{ ...ROW, amount: null, payment_amount: null }] });
  await processExpiredContacts(r.deps);
  assert.equal(r.calls.expired[0].penalty, 330);
});

test('ancien contact sans acheteur identifié : pas de vérification de message, échec normal', async () => {
  const { deps, calls } = setup({ rows: [{ ...ROW, buyer_id: null }], sellerWrote: true });
  assert.deepEqual(await processExpiredContacts(deps), { expired: 1, rescued: 0 });
  assert.equal(calls.established.length, 0);
});
