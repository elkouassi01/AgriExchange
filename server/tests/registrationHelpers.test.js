const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// Doublure du dépôt utilisateurs, installée avant de charger registrationHelpers
const repoPath = path.join(__dirname, '..', 'repositories', 'mysqlUserRepository.js');
const LIGHT = { id: 'light', role: 'consommateur', isVerified: false, derniereConnexion: null, compteLeger: true };
const ABANDONED = { id: 'ab', role: 'consommateur', isVerified: false, derniereConnexion: null, compteLeger: false };
const byDigits = { '2250707070707': LIGHT, '2250808080808': ABANDONED };
require.cache[repoPath] = {
  id: repoPath, filename: repoPath, loaded: true,
  exports: {
    findUserByEmail: async () => null,
    findUserByContact: async (c) => (c === '+2250707070707' ? LIGHT : null),
    findUserByNormalizedContact: async (d) => byDigits[d] || null,
  },
};
const { resolveRegistrationTarget } = require('../utils/registrationHelpers');

const LIGHT_MSG = 'Ce numéro a déjà un compte VivriMarket. Utilisez « Mot de passe oublié » pour l\'activer.';

test('un compte léger n\'est PAS repris par une inscription (sinon on lirait ses conversations sans OTP)', async () => {
  assert.deepEqual(await resolveRegistrationTarget('pirate@example.com', '+2250707070707'), { conflict: LIGHT_MSG });
});

test('le numéro est reconnu même écrit autrement', async () => {
  assert.deepEqual(await resolveRegistrationTarget('pirate@example.com', '+225 07 07 07 07 07'), { conflict: LIGHT_MSG });
});

test('une inscription abandonnée (non léger) reste reprenable', async () => {
  assert.deepEqual(await resolveRegistrationTarget('awa@example.com', '+225 08 08 08 08 08'), { reusable: ABANDONED });
});
