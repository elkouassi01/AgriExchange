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

  const existing = await userRepo.findUserByNormalizedContact(digits);
  if (existing) return { user: existing, created: false };

  const nom = (name || '').trim() || `Client ••${digits.slice(-2)}`;
  const user = await userRepo.createLightUser({ nom, contactDigits: digits, passwordHash: await hashPassword() });
  return { user, created: true };
};

module.exports = { findOrCreateBuyer };
