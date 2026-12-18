const test = require('node:test');
const assert = require('node:assert/strict');
const { getOTPTemplate, getGenericTemplate, SENDER_NAME } = require('../utils/emailService');

const allText = (t) => `${t.subject}\n${t.html}\n${t.text}`;

test('les e-mails sont envoyés au nom de VivriMarket', () => {
  assert.equal(SENDER_NAME, 'VivriMarket');
});

test('e-mail du code de vérification : VivriMarket, plus aucune mention d\'AgriExchange', () => {
  const t = getOTPTemplate('482915', 'Awa', 10);
  assert.equal(t.subject, 'Code de vérification VivriMarket - 482915');
  assert.ok(allText(t).includes('VivriMarket'));
  assert.ok(!/agriexchange/i.test(allText(t)));
});

test('modèle générique : VivriMarket, plus aucune mention d\'AgriExchange', () => {
  const t = getGenericTemplate('Nouvelle denrée', '<p>Bonjour</p>', 'Bonjour');
  assert.ok(t.html.includes('VivriMarket'));
  assert.ok(!/agriexchange/i.test(allText(t)));
});
