const test = require('node:test');
const assert = require('node:assert/strict');
const { startBackgroundJobs } = require('../utils/startupJobs');

const setup = () => {
  const started = [];
  const deps = {
    initWhatsApp: () => started.push('whatsapp'),
    startWhatsAppWatchdog: () => started.push('watchdog'),
    startContactRequestCron: () => started.push('contactCron'),
  };
  return { started, deps };
};

test('WhatsApp activé : WhatsApp, sa surveillance et la tâche des échéances démarrent', () => {
  const { started, deps } = setup();
  startBackgroundJobs({ whatsappEnabled: true }, deps);
  assert.deepEqual(started.sort(), ['contactCron', 'watchdog', 'whatsapp']);
});

test('WhatsApp désactivé : la tâche des échéances (pénalités à 72 h) démarre quand même', () => {
  const { started, deps } = setup();
  startBackgroundJobs({ whatsappEnabled: false }, deps);
  assert.deepEqual(started, ['contactCron']);
});
