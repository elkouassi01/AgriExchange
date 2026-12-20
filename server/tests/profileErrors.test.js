const test = require('node:test');
const assert = require('node:assert/strict');
const { profileUpdateError } = require('../utils/profileErrors');

const dup = (key) => Object.assign(new Error(`Duplicate entry 'x' for key '${key}'`), {
  code: 'ER_DUP_ENTRY', sqlMessage: `Duplicate entry 'x' for key '${key}'`,
});

test('numéro déjà utilisé par un autre compte : 409 avec un message clair', () => {
  assert.deepEqual(profileUpdateError(dup('uq_users_contact')), {
    status: 409,
    message: 'Ce numéro de téléphone est déjà utilisé par un autre compte.',
  });
});

test('e-mail déjà utilisé par un autre compte : 409 avec un message clair', () => {
  assert.deepEqual(profileUpdateError(dup('uq_users_email')), {
    status: 409,
    message: 'Cette adresse e-mail est déjà utilisée par un autre compte.',
  });
});

test('message générique personnalisable (admin), doublon toujours explicite', () => {
  const ADMIN_MSG = "Échec de mise à jour de l'utilisateur";
  assert.deepEqual(profileUpdateError(new Error('x'), ADMIN_MSG), { status: 500, message: ADMIN_MSG });
  assert.equal(profileUpdateError(dup('uq_users_contact'), ADMIN_MSG).status, 409);
});

test('autre erreur : 500 générique, inchangé', () => {
  assert.deepEqual(profileUpdateError(new Error('connexion perdue')), {
    status: 500,
    message: 'Erreur lors de la mise à jour du profil',
  });
});
