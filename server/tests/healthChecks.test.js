const test = require('node:test');
const assert = require('node:assert/strict');
const { checkDatabase, checkWhatsApp } = require('../utils/healthChecks');

test('base de données qui répond : 200 OK', async () => {
  assert.deepEqual(await checkDatabase({ ping: async () => {} }), { httpStatus: 200, body: { status: 'OK' } });
});

test('base de données en erreur : 503 DOWN', async () => {
  const r = await checkDatabase({ ping: async () => { throw new Error('ECONNREFUSED'); } });
  assert.deepEqual(r, { httpStatus: 503, body: { status: 'DOWN' } });
});

test('base de données qui ne répond pas à temps : 503 DOWN (pas d\'attente infinie)', async () => {
  const t0 = Date.now();
  const r = await checkDatabase({ ping: () => new Promise(() => {}), timeoutMs: 100 });
  assert.equal(r.httpStatus, 503);
  assert.ok(Date.now() - t0 < 1000);
});

test('WhatsApp connecté : 200 OK', () => {
  assert.deepEqual(checkWhatsApp({ enabled: true, ready: true, qr: false }), { httpStatus: 200, body: { status: 'OK' } });
});

test('WhatsApp bloqué : 503 DOWN', () => {
  assert.deepEqual(checkWhatsApp({ enabled: true, ready: false, qr: false }), { httpStatus: 503, body: { status: 'DOWN' } });
});

test('WhatsApp attend un QR : 503 QR_REQUIRED (un humain doit agir)', () => {
  assert.deepEqual(checkWhatsApp({ enabled: true, ready: false, qr: true }), { httpStatus: 503, body: { status: 'QR_REQUIRED' } });
});

test('WhatsApp désactivé volontairement : 200 DISABLED (pas d\'alerte)', () => {
  assert.deepEqual(checkWhatsApp({ enabled: false, ready: false, qr: false }), { httpStatus: 200, body: { status: 'DISABLED' } });
});
