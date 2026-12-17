// Règles métier du contact payé (voir docs/superpowers/specs/2026-12-17-contact-chat-whatsapp-design.md)

// Délai laissé au vendeur pour envoyer son premier message après le paiement du contact
const CONTACT_DELAY_HOURS = 72;
// Longueur maximale d'un texte relayé entre WhatsApp et la plateforme
const RELAY_MAX_LENGTH = 2000;

// Numéro réduit à ses chiffres (indicatif compris) ; null s'il est trop court pour être un numéro
const normalizePhone = (raw) => {
  if (raw === null || raw === undefined) return null;
  const digits = String(raw).replace(/@.*$/, '').replace(/\D/g, '');
  return digits.length >= 8 ? digits : null;
};

const samePhone = (a, b) => {
  const na = normalizePhone(a);
  return na !== null && na === normalizePhone(b);
};

// 110 % du montant payé, arrondi au franc supérieur, en entiers (150 * 1.1 vaut 165,000…03 en flottant)
const computePenalty = (amount) => Math.ceil((Math.round(amount) * 110) / 100);

const formatRelayText = ({ produitNom, senderLabel, texte }) =>
  `*VivriMarket · ${produitNom}* — ${senderLabel}:\n${String(texte).slice(0, RELAY_MAX_LENGTH)}` +
  '\n\n_Répondez à ce message pour lui répondre._';

module.exports = { CONTACT_DELAY_HOURS, RELAY_MAX_LENGTH, normalizePhone, samePhone, computePenalty, formatRelayText };
