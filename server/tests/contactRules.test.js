const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CONTACT_DELAY_HOURS, RELAY_MAX_LENGTH, normalizePhone, samePhone, computePenalty, formatRelayText,
} = require('../utils/contactRules');

test('délai et longueur maximale', () => {
  assert.equal(CONTACT_DELAY_HOURS, 72);
  assert.equal(RELAY_MAX_LENGTH, 2000);
});

test('normalizePhone garde les chiffres et refuse les numéros trop courts', () => {
  assert.equal(normalizePhone('+225 07 79 44 09 61'), '2250779440961');
  assert.equal(normalizePhone('2250779440961@c.us'), '2250779440961');
  assert.equal(normalizePhone('12 34'), null);
  assert.equal(normalizePhone(null), null);
  assert.equal(normalizePhone(undefined), null);
});

test('samePhone ignore le format', () => {
  assert.ok(samePhone('+212 779-440-961', '212779440961'));
  assert.ok(!samePhone('212779440961', '212779440962'));
  assert.ok(!samePhone(null, null));
});

test('computePenalty = 110 % arrondi au franc supérieur, sans erreur de flottant', () => {
  assert.equal(computePenalty(150), 165);
  assert.equal(computePenalty(300), 330);
  assert.equal(computePenalty(151), 167);
});

test('formatRelayText', () => {
  assert.equal(
    formatRelayText({ produitNom: 'Tomates', senderLabel: 'Awa', texte: 'Bonjour' }),
    '*VivriMarket · Tomates* — Awa:\nBonjour\n\n_Répondez à ce message pour lui répondre._',
  );
  const long = formatRelayText({ produitNom: 'T', senderLabel: 'A', texte: 'x'.repeat(2500) });
  assert.ok(long.includes('x'.repeat(2000)));
  assert.ok(!long.includes('x'.repeat(2001)));
});
