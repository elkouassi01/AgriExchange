const test = require('node:test');
const assert = require('node:assert/strict');
const { findOrCreateBuyer } = require('../services/lightAccountService');

const makeRepo = ({ byId = {}, byDigits = {} } = {}) => {
  const calls = { createLightUser: [] };
  return {
    calls,
    findUserById: async (id) => byId[id] || null,
    findUserByNormalizedContact: async (d) => byDigits[d] || null,
    createLightUser: async (data) => { calls.createLightUser.push(data); return { id: 'new', nom: data.nom, compteLeger: true }; },
  };
};
const deps = (userRepo) => ({ userRepo, hashPassword: async () => 'hash' });

test('acheteur connecté : on prend son compte', async () => {
  const repo = makeRepo({ byId: { u1: { id: 'u1' } } });
  const r = await findOrCreateBuyer({ buyerUserId: 'u1', phone: '+225 07 79 44 09 61' }, deps(repo));
  assert.equal(r.user.id, 'u1');
  assert.equal(r.created, false);
  assert.equal(repo.calls.createLightUser.length, 0);
});

test('numéro porté par un compte NON vérifié (créé par n\'importe qui) : converti en compte léger, pas rattaché tel quel', async () => {
  const repo = makeRepo({ byDigits: { '2250779440961': { id: 'squat', isVerified: false, compteLeger: false } } });
  repo.calls.convert = [];
  repo.convertToLightUser = async (id, data) => { repo.calls.convert.push({ id, ...data }); return { id, compteLeger: true }; };
  const r = await findOrCreateBuyer({ phone: '+225 07 79 44 09 61', name: 'Awa' }, deps(repo));
  assert.deepEqual(repo.calls.convert, [{ id: 'squat', nom: 'Awa', contactDigits: '2250779440961', passwordHash: 'hash' }]);
  assert.equal(r.user.id, 'squat');
  assert.equal(r.created, true);
});

test('visiteur dont le numéro a déjà un compte vérifié : on le rattache', async () => {
  const repo = makeRepo({ byDigits: { '2250779440961': { id: 'u2', isVerified: true } } });
  const r = await findOrCreateBuyer({ phone: '+225 07 79 44 09 61', name: 'Awa' }, deps(repo));
  assert.equal(r.user.id, 'u2');
  assert.equal(r.created, false);
  assert.equal(repo.calls.createLightUser.length, 0);
});

test('visiteur inconnu : compte léger avec le nom saisi', async () => {
  const repo = makeRepo();
  const r = await findOrCreateBuyer({ phone: '+225 07 79 44 09 61', name: 'Awa K.' }, deps(repo));
  assert.equal(r.created, true);
  assert.deepEqual(repo.calls.createLightUser[0], { nom: 'Awa K.', contactDigits: '2250779440961', passwordHash: 'hash' });
});

test('visiteur sans nom : « Client ••61 »', async () => {
  const repo = makeRepo();
  await findOrCreateBuyer({ phone: '2250779440961', name: '  ' }, deps(repo));
  assert.equal(repo.calls.createLightUser[0].nom, 'Client ••61');
});

test('création simultanée (numéro déjà pris entre-temps) : on reprend le compte créé par l\'autre appel', async () => {
  let lookups = 0;
  const repo = {
    findUserById: async () => null,
    findUserByNormalizedContact: async () => (lookups++ === 0 ? null : { id: 'other' }),
    createLightUser: async () => { const e = new Error('Duplicate entry'); e.code = 'ER_DUP_ENTRY'; throw e; },
  };
  const r = await findOrCreateBuyer({ phone: '2250779440961' }, deps(repo));
  assert.equal(r.user.id, 'other');
  assert.equal(r.created, false);
});

test('ni compte ni numéro valide : erreur BUYER_PHONE_REQUIRED', async () => {
  await assert.rejects(findOrCreateBuyer({ phone: '12' }, deps(makeRepo())), { code: 'BUYER_PHONE_REQUIRED' });
});
