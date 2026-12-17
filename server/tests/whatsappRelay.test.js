const test = require('node:test');
const assert = require('node:assert/strict');
const { createRelayQueue } = require('../services/whatsappRelay');

// Horloge simulée : sleep(ms) avance le temps sans attendre
const fakeClock = () => {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { t += ms; } };
};

test('envois dans l\'ordre, espacés d\'au moins 1500 ms', async () => {
  const clock = fakeClock();
  const sent = [];
  const q = createRelayQueue({
    sendWhatsApp: async (phone, text) => { sent.push({ phone, text, at: clock.now() }); return { success: true, id: 'id-' + sent.length }; },
    sleep: clock.sleep, now: clock.now,
  });
  const results = await Promise.all([q.enqueue('1', 'a'), q.enqueue('2', 'b'), q.enqueue('3', 'c')]);
  assert.deepEqual(sent.map((s) => s.text), ['a', 'b', 'c']);
  assert.ok(sent[1].at - sent[0].at >= 1500);
  assert.ok(sent[2].at - sent[1].at >= 1500);
  assert.deepEqual(results.map((r) => r.id), ['id-1', 'id-2', 'id-3']);
});

test('deux échecs puis succès : réussi au 3e essai', async () => {
  const clock = fakeClock();
  let n = 0;
  const q = createRelayQueue({
    sendWhatsApp: async () => (++n < 3 ? { success: false, error: 'x' } : { success: true, id: 'ok' }),
    sleep: clock.sleep, now: clock.now,
  });
  assert.deepEqual(await q.enqueue('1', 'a'), { success: true, id: 'ok' });
  assert.equal(n, 3);
});

test('trois échecs (dont une exception) : success false, sans exception', async () => {
  const clock = fakeClock();
  let n = 0;
  const q = createRelayQueue({
    sendWhatsApp: async () => { n++; if (n === 2) throw new Error('boom'); return { success: false }; },
    sleep: clock.sleep, now: clock.now,
  });
  assert.deepEqual(await q.enqueue('1', 'a'), { success: false, id: null });
  assert.equal(n, 3);
});

test('un envoi raté ne bloque pas le suivant', async () => {
  const clock = fakeClock();
  const q = createRelayQueue({
    sendWhatsApp: async (phone) => (phone === 'bad' ? { success: false } : { success: true, id: 'ok' }),
    sleep: clock.sleep, now: clock.now,
  });
  const [bad, good] = await Promise.all([q.enqueue('bad', 'a'), q.enqueue('good', 'b')]);
  assert.equal(bad.success, false);
  assert.deepEqual(good, { success: true, id: 'ok' });
});
