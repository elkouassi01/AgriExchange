const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// Doublure du dépôt utilisateurs, installée avant de charger registrationHelpers
const repoPath = path.join(__dirname, '..', 'repositories', 'mysqlUserRepository.js');
const LIGHT = { id: 'light', role: 'consommateur', isVerified: false, derniereConnexion: null, compteLeger: true };
require.cache[repoPath] = {
  id: repoPath, filename: repoPath, loaded: true,
  exports: {
    findUserByEmail: async () => null,
    findUserByContact: async (c) => (c === '+2250707070707' ? LIGHT : null),
  },
};
const { resolveRegistrationTarget } = require('../utils/registrationHelpers');

test('un compte léger est repris par une inscription normale avec le même numéro', async () => {
  assert.deepEqual(await resolveRegistrationTarget('awa@example.com', '+2250707070707'), { reusable: LIGHT });
});
