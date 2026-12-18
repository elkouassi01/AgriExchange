const test = require('node:test');
const assert = require('node:assert/strict');
const { createWatchdog } = require('../utils/whatsappWatchdog');

const MIN = 60 * 1000;

const setup = ({ state = { ready: false, qr: false }, history = [] } = {}) => {
  let t = 0;
  let stored = [...history];
  const calls = { restarts: 0, logs: [] };
  const current = { ...state };
  const wd = createWatchdog({
    getState: () => current,
    restart: () => { calls.restarts++; },
    store: { read: () => stored, write: (h) => { stored = h; } },
    now: () => t,
    log: (m) => calls.logs.push(m),
  });
  return { wd, calls, current, tick: (ms) => { t += ms; }, stored: () => stored };
};

test('WhatsApp prêt : aucune action', () => {
  const s = setup({ state: { ready: true, qr: false } });
  s.tick(30 * MIN);
  assert.equal(s.wd.check(), 'ok');
  assert.equal(s.calls.restarts, 0);
});

test('bloqué moins de 5 min après le démarrage : on attend', () => {
  const s = setup();
  s.tick(4 * MIN);
  assert.equal(s.wd.check(), 'waiting');
  assert.equal(s.calls.restarts, 0);
});

test('bloqué 5 min (ni prêt ni QR) : redémarrage, noté dans l\'historique', () => {
  const s = setup();
  s.tick(5 * MIN);
  assert.equal(s.wd.check(), 'restart');
  assert.equal(s.calls.restarts, 1);
  assert.deepEqual(s.stored(), [5 * MIN]);
});

test('QR en attente : pas de redémarrage (un humain doit scanner)', () => {
  const s = setup({ state: { ready: false, qr: true } });
  s.tick(60 * MIN);
  assert.equal(s.wd.check(), 'ok');
  assert.equal(s.calls.restarts, 0);
});

test('redevenu prêt puis de nouveau bloqué : le délai de 5 min repart de zéro', () => {
  const s = setup({ state: { ready: true, qr: false } });
  s.tick(20 * MIN);
  s.wd.check();
  s.current.ready = false;            // déconnexion
  s.tick(1 * MIN);
  assert.equal(s.wd.check(), 'waiting');
  s.tick(4 * MIN);
  assert.equal(s.wd.check(), 'waiting');
  s.tick(1 * MIN);
  assert.equal(s.wd.check(), 'restart');
});

test('déjà 3 redémarrages dans l\'heure : on abandonne et on alerte une seule fois', () => {
  const s = setup({ history: [-50 * MIN, -30 * MIN, -10 * MIN] });
  s.tick(5 * MIN);
  assert.equal(s.wd.check(), 'gave_up');
  s.tick(1 * MIN);
  assert.equal(s.wd.check(), 'gave_up');
  assert.equal(s.calls.restarts, 0);
  assert.equal(s.calls.logs.filter((m) => m.includes('abandon')).length, 1);
});

test('les redémarrages de plus d\'une heure ne comptent plus', () => {
  const s = setup({ history: [-120 * MIN, -90 * MIN, -70 * MIN] });
  s.tick(5 * MIN);
  assert.equal(s.wd.check(), 'restart');
  assert.deepEqual(s.stored(), [5 * MIN]);
});
