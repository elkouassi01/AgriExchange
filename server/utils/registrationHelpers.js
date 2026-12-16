// Inscription : réutiliser l'adresse e-mail / le numéro d'une inscription abandonnée.
//
// Les routes d'inscription (consommateur, agriculteur gratuit) créent le compte tout de
// suite, « non vérifié », puis envoient un OTP. Si l'utilisateur abandonne avant de saisir
// le code, son e-mail et son numéro restaient bloqués (« Email déjà utilisé »).
// Un compte est « abandonné » s'il n'a jamais été vérifié ET ne s'est jamais connecté ET
// n'est pas admin : on le reprend alors au lieu de refuser la nouvelle inscription.
const mysqlUserRepository = require('../repositories/mysqlUserRepository');

const isAbandoned = (u) => Boolean(u) && !u.isVerified && !u.derniereConnexion && u.role !== 'admin';

// Renvoie { conflict: 'message' } (compte réel déjà existant), ou { reusable: user|null }.
async function resolveRegistrationTarget(email, contact) {
  const byEmail = await mysqlUserRepository.findUserByEmail(email);
  const byContact = await mysqlUserRepository.findUserByContact(contact);

  if (byEmail && !isAbandoned(byEmail)) return { conflict: 'Email déjà utilisé.' };
  if (byContact && !isAbandoned(byContact)) return { conflict: 'Contact déjà utilisé.' };
  // Deux inscriptions abandonnées différentes (e-mail d'une, numéro d'une autre) : cas rare, on refuse
  if (byEmail && byContact && byEmail.id !== byContact.id) return { conflict: 'Contact déjà utilisé.' };

  return { reusable: byEmail || byContact || null };
}

module.exports = { isAbandoned, resolveRegistrationTarget };
