// Erreur de mise à jour du profil → réponse compréhensible pour l'utilisateur.
// Les index uniques de users (contact, email) produisent ER_DUP_ENTRY : on dit lequel.
const profileUpdateError = (err, fallbackMessage = 'Erreur lors de la mise à jour du profil') => {
  if (err && err.code === 'ER_DUP_ENTRY') {
    const detail = String(err.sqlMessage || err.message || '');
    if (detail.includes('uq_users_contact')) {
      return { status: 409, message: 'Ce numéro de téléphone est déjà utilisé par un autre compte.' };
    }
    if (detail.includes('uq_users_email')) {
      return { status: 409, message: 'Cette adresse e-mail est déjà utilisée par un autre compte.' };
    }
  }
  return { status: 500, message: fallbackMessage };
};

module.exports = { profileUpdateError };
