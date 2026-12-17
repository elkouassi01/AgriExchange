// Contact payé : ouverture de la conversation à partir d'un paiement confirmé.
// Spec : docs/superpowers/specs/2026-12-17-contact-chat-whatsapp-design.md
const { CONTACT_DELAY_HOURS, computePenalty } = require('../utils/contactRules');

const CHANNELS = { channels: ['whatsapp', 'inapp'] };

const defaultDeps = () => ({
  paymentRepo: require('../repositories/mysqlPaymentRepository'),
  productRepo: require('../repositories/mysqlProductRepository'),
  contactRequestRepo: require('../repositories/mysqlContactRequestRepository'),
  findOrCreateBuyer: require('./lightAccountService').findOrCreateBuyer,
  // Chargé à l'appel : chatService dépend du relais WhatsApp
  chatSend: (message) => require('./chatService').send(message),
  notifyByPhone: (phone, subject, message) =>
    require('../utils/notificationService').sendByPhone(phone, subject, message, CHANNELS),
});

const NOTHING = { created: false, contactRequestId: null };

// Appelée par le webhook de paiement ET par /check : un seul contact par paiement (uq_cr_payment).
const openContactFromPayment = async (txId, deps = defaultDeps()) => {
  const { paymentRepo, productRepo, contactRequestRepo, findOrCreateBuyer, chatSend, notifyByPhone } = deps;

  const payment = await paymentRepo.findByTransactionId(txId);
  if (!payment || payment.status !== 'paid') return NOTHING;

  const product = await productRepo.findProductById(payment.product_id);
  if (!product) return NOTHING;
  const productId = product.id || payment.product_id;

  let buyer;
  let buyerCreated;
  try {
    ({ user: buyer, created: buyerCreated } = await findOrCreateBuyer({
      buyerUserId: payment.buyer_user_id,
      phone: payment.buyer_phone,
      name: payment.buyer_name,
    }));
  } catch (err) {
    if (err.code === 'BUYER_PHONE_REQUIRED') {
      console.warn(`[Contact] Paiement ${txId} sans acheteur identifiable : pas de conversation`);
      return NOTHING;
    }
    throw err;
  }
  if (buyer.id === product.sellerId) return NOTHING;

  const sellerPhone = (product.vendeur && product.vendeur.contact) || '';
  const amount = Number(payment.amount) || 0;
  const { created, id } = await contactRequestRepo.insertIfAbsent({
    paymentId: txId,
    productId,
    productNom: product.nom,
    sellerId: product.sellerId,
    sellerPhone,
    buyerId: buyer.id,
    buyerPhone: buyer.contact || payment.buyer_phone,
    buyerEmail: payment.buyer_email,
    amount,
    // Calculée par la base : la connexion mysql2 est en UTC, NOW() dans le fuseau du serveur
    // (CET) — une date JS donnerait 71 h au lieu de 72 h.
    delayHours: CONTACT_DELAY_HOURS,
  });
  if (!created) return { created: false, contactRequestId: id };

  // Avertir le vendeur d'abord : le message de l'acheteur arrive juste après, relayé sur WhatsApp
  if (sellerPhone) {
    await notifyByPhone(
      sellerPhone,
      'Nouvel acheteur',
      `Un acheteur a payé pour vous contacter au sujet de *${product.nom}*.\n\n` +
        `Répondez-lui dans les *${CONTACT_DELAY_HOURS} heures* : directement ici sur WhatsApp (avec « Répondre » sur son message), ` +
        'ou dans votre messagerie VivriMarket.\n\n' +
        `_Sans réponse, votre étale sera suspendu et une pénalité de ${computePenalty(amount)} FCFA vous sera appliquée._`
    ).catch((e) => console.error('[Contact] Notification vendeur :', e.message));
  }

  try {
    await chatSend({
      senderId: buyer.id,
      receiverId: product.sellerId,
      produitId: productId,
      texte: `Bonjour, je suis intéressé(e) par *${product.nom}*. (Contact débloqué via VivriMarket)`,
    });
  } catch (e) {
    console.error('[Contact] Message d\'ouverture :', e.message);
  }

  const activation = buyerCreated && buyer.compteLeger
    ? '\n\nUn compte VivriMarket a été créé avec ce numéro. Pour retrouver vos conversations sur le site, ' +
      'utilisez « Mot de passe oublié » avec ce numéro.'
    : '';
  await notifyByPhone(
    buyer.contact || payment.buyer_phone,
    'Paiement confirmé',
    `Merci ! Votre demande de contact pour *${product.nom}* a été transmise au vendeur.\n\n` +
      `Il a *${CONTACT_DELAY_HOURS} heures* pour vous répondre. Ses messages vous arriveront ici, sur WhatsApp : ` +
      `répondez-y directement pour lui écrire.${activation}`
  ).catch((e) => console.error('[Contact] Notification acheteur :', e.message));

  return { created: true, contactRequestId: id };
};

// Tâche horaire : contacts dont les 72 h sont écoulées sans message du vendeur.
const processExpiredContacts = async (deps = defaultDeps()) => {
  const { contactRequestRepo, notifyByPhone } = deps;
  const rows = await contactRequestRepo.getExpiredPending();
  let expired = 0;
  let rescued = 0;

  for (const row of rows) {
    // Filet de sécurité : le vendeur a pu écrire sans que le contact passe en « établi »
    // (WhatsApp coupé, réponse non rattachée…) — on ne pénalise jamais un vendeur qui a écrit.
    if (row.buyer_id && await contactRequestRepo.hasSellerMessageSince(row.seller_id, row.buyer_id, row.created_at)) {
      await contactRequestRepo.markEstablished(row.seller_id, row.buyer_id, 'platform');
      rescued++;
      continue;
    }

    const amount = Number(row.amount) || Number(row.payment_amount) || 300;
    const penalty = computePenalty(amount);
    if (!(await contactRequestRepo.expireWithPenalty(row.id, row.seller_id, penalty))) continue;
    expired++;

    const produit = row.product_nom || 'votre denrée';
    await notifyByPhone(
      row.seller_phone,
      'Étale suspendu',
      `Bonjour ${row.seller_nom || ''},\n\nVous n'avez pas répondu dans les ${CONTACT_DELAY_HOURS} heures à l'acheteur ` +
        `qui a payé pour vous contacter au sujet de *${produit}*.\n\n` +
        `Votre étale est *suspendu* et une pénalité de *${penalty} FCFA* vous est appliquée. ` +
        'Pour être réactivé, réglez cette pénalité auprès de VivriMarket.'
    ).catch((e) => console.error('[Contact] Avis de suspension :', e.message));

    if (row.buyer_phone) {
      await notifyByPhone(
        row.buyer_phone,
        'Vendeur sans réponse',
        `Le vendeur de *${produit}* n'a pas répondu dans les ${CONTACT_DELAY_HOURS} heures. ` +
          `Vous serez remboursé de ${amount} FCFA par VivriMarket.`
      ).catch((e) => console.error('[Contact] Avis de remboursement :', e.message));
    }
  }

  if (rows.length) console.log(`[Contact] Échéances : ${expired} échec(s), ${rescued} rattrapé(s)`);
  return { expired, rescued };
};

module.exports = { openContactFromPayment, processExpiredContacts };
