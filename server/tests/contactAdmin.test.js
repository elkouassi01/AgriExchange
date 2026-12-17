const test = require('node:test');
const assert = require('node:assert/strict');
const { refundContact, reactivateSeller } = require('../services/contactAdmin');

const ADMIN = { id: 'admin1', nom: 'Admin' };

const setup = () => {
  let refunded = false;
  const calls = { audit: [], reactivated: [] };
  const deps = {
    contactRequestRepo: {
      markRefunded: async () => { if (refunded) return false; refunded = true; return true; },
      findById: async (id) => ({ id, product_nom: 'Tomates', amount: 150 }),
      reactivateSeller: async (id) => { calls.reactivated.push(id); return true; },
    },
    auditLog: { logAction: async (a) => { calls.audit.push(a); } },
  };
  return { deps, calls };
};

test('rembourser un contact échoué : 200 et trace d\'audit ; une 2e fois : 409', async () => {
  const { deps, calls } = setup();
  const first = await refundContact({ id: 'cr1', admin: ADMIN }, deps);
  assert.equal(first.status, 200);
  assert.equal(calls.audit.length, 1);
  assert.equal(calls.audit[0].action, 'contact.refund');
  assert.equal(calls.audit[0].targetId, 'cr1');
  const second = await refundContact({ id: 'cr1', admin: ADMIN }, deps);
  assert.equal(second.status, 409);
  assert.equal(second.body.message, 'Ce contact n\'est pas à rembourser (déjà remboursé ou non échoué).');
  assert.equal(calls.audit.length, 1);
});

test('réactiver un vendeur : trace d\'audit user.unsuspend', async () => {
  const { deps, calls } = setup();
  const r = await reactivateSeller({ sellerId: 's1', admin: ADMIN }, deps);
  assert.equal(r.status, 200);
  assert.deepEqual(calls.reactivated, ['s1']);
  assert.equal(calls.audit[0].action, 'user.unsuspend');
});
