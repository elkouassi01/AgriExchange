const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeUser } = require('../controllers/adminController');

test('l\'admin ne reçoit ni le mot de passe ni le code OTP en cours d\'un utilisateur', () => {
  const out = sanitizeUser({
    id: 'u1', nom: 'Awa', email: 'awa@example.com', role: 'consommateur', isVerified: false,
    motDePasse: '$2a$12$hash', mot_de_passe: '$2a$12$hash', otp: '482915', otpExpire: new Date(),
  });
  assert.equal(out.id, 'u1');
  assert.equal(out.nom, 'Awa');
  assert.equal(out.isVerified, false);
  for (const secret of ['motDePasse', 'mot_de_passe', 'otp', 'otpExpire']) {
    assert.equal(secret in out, false, `${secret} ne doit pas être renvoyé`);
  }
});

test('utilisateur absent : null', () => {
  assert.equal(sanitizeUser(null), null);
});
