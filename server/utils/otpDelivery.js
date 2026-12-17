// Interprète le résultat de notificationService.sendOTPNotification : quels canaux
// ont réellement livré le code ? Ne manipule JAMAIS le code OTP lui-même.

const summarizeOtpDelivery = (results) => ({
  whatsapp: !!(results && results.whatsapp && results.whatsapp.success),
  email: !!(results && results.email && results.email.success),
});

const channelLabel = (delivery) => {
  if (delivery.whatsapp && delivery.email) return 'par WhatsApp et par e-mail';
  if (delivery.whatsapp) return 'par WhatsApp';
  if (delivery.email) return 'par e-mail';
  return null;
};

const FAILURE_SUFFIX =
  "Nous n'avons pas pu vous envoyer le code. Appuyez sur « Renvoyer le code » dans quelques instants ou contactez le support.";

// Appelle l'envoi sans jamais faire échouer la route : une exception = aucun canal.
const sendOtpSafely = async (notificationService, ...args) => {
  try {
    const results = await notificationService.sendOTPNotification(...args);
    return summarizeOtpDelivery(results);
  } catch (e) {
    console.error('[OTP] Envoi impossible :', e.message);
    return { whatsapp: false, email: false };
  }
};

const registrationMessage = (delivery) => {
  const label = channelLabel(delivery);
  return label
    ? `Inscription réussie ! Votre code de vérification vous a été envoyé ${label}.`
    : `Inscription réussie, mais ${FAILURE_SUFFIX.charAt(0).toLowerCase()}${FAILURE_SUFFIX.slice(1)}`;
};

const resendMessage = (delivery) => {
  const label = channelLabel(delivery);
  return label
    ? `Nouveau code envoyé ${label}.`
    : `Échec de l'envoi : ${FAILURE_SUFFIX.charAt(0).toLowerCase()}${FAILURE_SUFFIX.slice(1)}`;
};

const resetMessage = (delivery) => {
  const label = channelLabel(delivery);
  return label
    ? `Si ce numéro est enregistré, un code de réinitialisation a été envoyé ${label}.`
    : `Échec de l'envoi : ${FAILURE_SUFFIX.charAt(0).toLowerCase()}${FAILURE_SUFFIX.slice(1)}`;
};

module.exports = { summarizeOtpDelivery, sendOtpSafely, registrationMessage, resendMessage, resetMessage };
