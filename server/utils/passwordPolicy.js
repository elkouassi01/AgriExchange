// Règle unique sur les mots de passe : 6 caractères minimum, rien d'autre.
// Garder en phase avec le client (InscriptionPage, ForgotPassword, EditUserPage).
const MIN_PASSWORD_LENGTH = 6;
const PASSWORD_TOO_SHORT_MESSAGE = `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères`;

// true si `motDePasse` est une chaîne d'au moins MIN_PASSWORD_LENGTH caractères
const isValidPassword = (motDePasse) =>
  typeof motDePasse === 'string' && motDePasse.length >= MIN_PASSWORD_LENGTH;

module.exports = { MIN_PASSWORD_LENGTH, PASSWORD_TOO_SHORT_MESSAGE, isValidPassword };
