const subscriptionQuotas = {
  BLEU: 1,
  GOLD: 5,
  PLATINUM: Infinity,
};

const sanitizeUser = (user) => {
  if (!user) return null;

  return {
    id: user.id || user._id,
    _id: user.id || user._id,
    nom: user.nom,
    prenom: user.prenom,
    email: user.email,
    role: user.role,
    contact: user.contact,
    fermeNom: user.fermeNom,
    localisation: user.localisation,
    typeExploitation: user.typeExploitation,
    photo: user.photo || null,
    estActif: user.estActif,
    isVerified: user.isVerified,
    derniereConnexion: user.derniereConnexion,
  };
};

module.exports = {
  sanitizeUser,
  subscriptionQuotas,
};
