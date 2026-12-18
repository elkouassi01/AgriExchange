const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEmailList } = require('../utils/emailList');

test('plusieurs adresses séparées par des virgules ou des points-virgules', () => {
  assert.deepEqual(
    parseEmailList(' bruce.djedje@gmail.com, elyseekouassi123456789@gmail.com ;autre@exemple.ci '),
    { valid: ['bruce.djedje@gmail.com', 'elyseekouassi123456789@gmail.com', 'autre@exemple.ci'], invalid: [] }
  );
});

test('doublons retirés (sans tenir compte des majuscules), entrées vides ignorées', () => {
  assert.deepEqual(parseEmailList('A@x.ci, a@X.ci,, '), { valid: ['A@x.ci'], invalid: [] });
});

test('adresses invalides signalées', () => {
  assert.deepEqual(parseEmailList('bon@exemple.ci, pas-une-adresse'), { valid: ['bon@exemple.ci'], invalid: ['pas-une-adresse'] });
});

test('vide ou absent : aucune adresse', () => {
  assert.deepEqual(parseEmailList(''), { valid: [], invalid: [] });
  assert.deepEqual(parseEmailList(undefined), { valid: [], invalid: [] });
});
