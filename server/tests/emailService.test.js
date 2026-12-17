const test = require('node:test');
const assert = require('node:assert/strict');
const { sendEmail } = require('../utils/emailService');

test('aucun envoi vers une adresse .invalid (compte léger)', async () => {
  const r = await sendEmail('2250707070707@compte-leger.invalid', { subject: 'x', html: 'x' });
  assert.equal(r.success, false);
  assert.equal(r.skipped, true);
});
