const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanupStaleBrowser, shutdownWithTimeout, isClientAlive } = require('../utils/whatsappLifecycle');

test('« prêt » exige que le Chrome de WhatsApp soit réellement vivant', () => {
  assert.equal(isClientAlive({ ready: true, browser: { isConnected: () => true } }), true);
  // Chrome mort après la connexion : plus prêt (la surveillance peut alors réagir)
  assert.equal(isClientAlive({ ready: true, browser: { isConnected: () => false } }), false);
  assert.equal(isClientAlive({ ready: true, browser: null }), false);
  assert.equal(isClientAlive({ ready: false, browser: { isConnected: () => true } }), false);
});

test('Puppeteer récent (propriété connected, sans isConnected()) : détecté aussi', () => {
  assert.equal(isClientAlive({ ready: true, browser: { connected: true } }), true);
  assert.equal(isClientAlive({ ready: true, browser: { connected: false } }), false);
});

const SESSION = '/var/www/agriexchange/.wwebjs_auth/session';

const fakeFs = (existing) => {
  const removed = [];
  return {
    removed,
    api: {
      existsSync: (p) => existing.includes(p),
      unlinkSync: (p) => { removed.push(p); },
    },
  };
};

test('Linux : arrête le Chrome orphelin de CETTE session, puis retire ses verrous', async () => {
  const runs = [];
  const fs = fakeFs([`${SESSION}/SingletonLock`, `${SESSION}/SingletonSocket`]);
  await cleanupStaleBrowser({
    sessionDir: SESSION, platform: 'linux', fsApi: fs.api,
    run: async (cmd, args) => { runs.push([cmd, ...args]); },
  });
  assert.deepEqual(runs, [['pkill', '-f', `user-data-dir=${SESSION}`]]);
  assert.deepEqual(fs.removed.sort(), [`${SESSION}/SingletonLock`, `${SESSION}/SingletonSocket`]);
});

test('aucun Chrome à arrêter (pkill échoue) : les verrous sont quand même retirés', async () => {
  const fs = fakeFs([`${SESSION}/SingletonCookie`]);
  await cleanupStaleBrowser({
    sessionDir: SESSION, platform: 'linux', fsApi: fs.api,
    run: async () => { throw new Error('exit code 1'); },
  });
  assert.deepEqual(fs.removed, [`${SESSION}/SingletonCookie`]);
});

test('Windows (poste de développement) : ne touche à rien', async () => {
  const runs = [];
  const fs = fakeFs([`${SESSION}/SingletonLock`]);
  await cleanupStaleBrowser({ sessionDir: SESSION, platform: 'win32', fsApi: fs.api, run: async (...a) => { runs.push(a); } });
  assert.equal(runs.length, 0);
  assert.equal(fs.removed.length, 0);
});

test('fermeture rapide : « destroyed »', async () => {
  assert.equal(await shutdownWithTimeout({ destroy: async () => {}, timeoutMs: 200 }), 'destroyed');
});

test('fermeture qui ne répond pas : on n\'attend pas plus que le délai', async () => {
  const t0 = Date.now();
  const r = await shutdownWithTimeout({ destroy: () => new Promise(() => {}), timeoutMs: 100 });
  assert.equal(r, 'timeout');
  assert.ok(Date.now() - t0 < 1000);
});

test('fermeture en erreur : « failed », sans exception', async () => {
  assert.equal(await shutdownWithTimeout({ destroy: async () => { throw new Error('mort'); }, timeoutMs: 200 }), 'failed');
});

test('pas de client WhatsApp : rien à fermer', async () => {
  assert.equal(await shutdownWithTimeout({ destroy: null, timeoutMs: 200 }), 'none');
});
