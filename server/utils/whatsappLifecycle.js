// Démarrage et arrêt propres du Chrome de WhatsApp (whatsapp-web.js / Puppeteer).
//
// Sans ça, un redémarrage de l'API (déploiement, PM2, surveillance) pouvait laisser l'ancien
// Chrome en vie : il garde la session verrouillée (fichiers Singleton*) et le nouveau client
// reste bloqué, sans erreur, jusqu'à ce que la surveillance redémarre encore le processus.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const SINGLETON_FILES = ['SingletonLock', 'SingletonSocket', 'SingletonCookie'];

const runCommand = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, (err) => (err ? reject(err) : resolve()));
});

// Arrête tout Chrome encore attaché à CETTE session (motif propre à son dossier de profil,
// absent de la ligne de commande de l'API elle-même), puis retire ses fichiers de verrou.
const cleanupStaleBrowser = async ({
  sessionDir, platform = process.platform, run = runCommand, fsApi = fs,
}) => {
  if (platform !== 'linux') return;
  try {
    await run('pkill', ['-f', `user-data-dir=${sessionDir}`]);
  } catch (_) { /* aucun processus trouvé : normal */ }
  for (const name of SINGLETON_FILES) {
    const file = `${sessionDir}/${name}`;
    try {
      if (fsApi.existsSync(file)) fsApi.unlinkSync(file);
    } catch (_) { /* best effort */ }
  }
};

// Ferme le client sans jamais bloquer l'arrêt de l'API plus que timeoutMs
// (PM2 tue le processus 1,6 s après lui avoir demandé de s'arrêter).
const shutdownWithTimeout = async ({ destroy, timeoutMs = 1200 }) => {
  if (!destroy) return 'none';
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), timeoutMs); });
  const closing = Promise.resolve().then(destroy).then(() => 'destroyed', () => 'failed');
  const result = await Promise.race([closing, timeout]);
  clearTimeout(timer);
  return result;
};

// whatsapp-web.js ne signale pas toujours la mort de son Chrome : « prêt » doit aussi
// vérifier que le navigateur est réellement connecté (sinon la surveillance ne voit rien).
const isClientAlive = ({ ready, browser }) => {
  if (!ready || !browser) return false;
  // Puppeteer ≥ 22 : propriété « connected » ; isConnected() n'existe plus que pour compatibilité
  if (typeof browser.connected === 'boolean') return browser.connected;
  return typeof browser.isConnected === 'function' && browser.isConnected() === true;
};

// Dossier de profil Chrome utilisé par LocalAuth({ dataPath: '.wwebjs_auth' }) (relatif au cwd de PM2)
const defaultSessionDir = () => path.resolve('.wwebjs_auth', 'session');

module.exports = { cleanupStaleBrowser, shutdownWithTimeout, isClientAlive, defaultSessionDir };
