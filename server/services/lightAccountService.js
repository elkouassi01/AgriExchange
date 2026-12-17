// Acheteur d'un contact payé : son compte, le compte qui porte déjà ce numéro,
// ou un compte léger créé à partir du numéro saisi au paiement.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { normalizePhone } = require('../utils/contactRules');

const defaultDeps = () => ({
  userRepo: require('../repositories/mysqlUserRepository'),
  hashPassword: async () => bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12),
});

const findOrCreateBuyer = async ({ buyerUserId, phone, name }, deps = defaultDeps()) => {
  const { userRepo, hashPassword } = deps;

  if (buyerUserId) {
    const user = await userRepo.findUserById(buyerUserId);
    if (user) return { user, created: false };
  }

  const digits = normalizePhone(phone);
  if (!digits) {
    const err = new Error('Numéro WhatsApp de l\'acheteur requis');
    err.code = 'BUYER_PHONE_REQUIRED';
    throw err;
  }

  const nom = (name || '').trim() || `Client ••${digits.slice(-2)}`;

  const existing = await userRepo.findUserByNormalizedContact(digits);
  if (existing && (existing.isVerified || existing.compteLeger || existing.role === 'admin')) {
    return { user: existing, created: false };
  }
  if (existing) {
    // Compte jamais vérifié : rien ne prouve que son créateur possède ce numéro. On le
    // convertit en compte léger (nouveau mot de passe inconnu, e-mail de substitution) :
    // seul le vrai titulaire pourra l'activer, par OTP sur ce numéro.
    const user = await userRepo.convertToLightUser(existing.id, { nom, contactDigits: digits, passwordHash: await hashPassword() });
    return { user, created: true };
  }

  try {
    const user = await userRepo.createLightUser({ nom, contactDigits: digits, passwordHash: await hashPassword() });
    return { user, created: true };
  } catch (err) {
    // Le webhook et /check arrivent ensemble : l'autre appel vient de créer ce compte
    if (err.code !== 'ER_DUP_ENTRY') throw err;
    const raced = await userRepo.findUserByNormalizedContact(digits);
    if (!raced) throw err;
    return { user: raced, created: false };
  }
};

module.exports = { findOrCreateBuyer };
