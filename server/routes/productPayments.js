const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
const { isMysql } = require('../utils/authHelpers');
const mysqlPaymentRepository = require('../repositories/mysqlPaymentRepository');
const mysqlProductRepository = require('../repositories/mysqlProductRepository');
const mysqlContactRequestRepository = require('../repositories/mysqlContactRequestRepository');
const mysqlUserRepository = require('../repositories/mysqlUserRepository');
const notificationService = require('../utils/notificationService');
const { sendPushToUser } = require('../utils/pushNotificationService');

const paymentService = require('../utils/paymentService');
const paymentTransactions = require('../utils/paymentTransactions');
const PRICE_VISITOR = 300;
const PRICE_CONSUMER = 150;

// Vérifie optionnellement le JWT (cookie httpOnly ou Bearer header) — retourne le payload ou null
const optionalAuth = (req) => {
  const token = req.cookies?.token ||
    (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null);
  if (!token) return null;
  try {
    return jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
};

// POST /api/v1/product-payments/webhook — CinetPay notification
router.post('/webhook', async (req, res) => {
  const data = req.body;

  try {
    const txId = data.transaction_id || data.cpm_trans_id;
    if (!txId) return res.status(400).send('Missing transaction_id');

    const providerId = await paymentTransactions.getProvider(txId);
    const verifyResult = await paymentService.checkPayment(providerId, txId);
    const isAccepted = verifyResult.accepted;

    if (isAccepted && isMysql()) {
      await mysqlPaymentRepository.markAsPaid(txId);
    }
    return res.status(200).send('OK');
  } catch (err) {
    console.error('[ProductPayment] Webhook error:', err);
    return res.status(500).send('Error');
  }
});

// POST /api/v1/product-payments/:productId/initiate
router.post('/:productId/initiate', async (req, res) => {
  const { productId } = req.params;

  try {
    if (isMysql()) {
      const product = await mysqlProductRepository.findProductById(productId);
      if (!product) {
        return res.status(404).json({ success: false, message: 'Denrée introuvable' });
      }
    }

    const decoded = optionalAuth(req);
    const isConsumer = decoded?.role === 'consommateur';
    const amount = isConsumer ? PRICE_CONSUMER : PRICE_VISITOR;

    const transactionId = `PV${randomUUID().replace(/-/g, '').substring(0, 26)}`;
    const origin = req.headers.origin || process.env.CLIENT_URL || 'https://vivrimarket.com';
    const serverUrl = process.env.SERVER_URL || 'https://vivrimarket.com';

    const providerId = await paymentService.getActiveProviderId();
    const nameParts = (req.body.customer_name || 'Visiteur').substring(0, 50).split(' ');
    const result = await paymentService.initPayment(providerId, {
      transactionId,
      amount,
      description: `Coordonnées vendeur - Denrée #${productId}`,
      clientFirstName: nameParts[0] || 'Visiteur',
      clientLastName: nameParts.slice(1).join(' ') || 'NA',
      clientEmail: req.body.customer_email || 'guest@vivrimarket.com',
      clientPhone: req.body.customer_phone || '',
      successUrl: `${origin}/produits/${productId}?tx_id=${transactionId}`,
      failedUrl: `${origin}/produits/${productId}`,
      notifyUrl: `${serverUrl}/api/v1/product-payments/webhook`,
    });

    if (result.paymentUrl) {
      await paymentTransactions.record(transactionId, providerId);
      if (isMysql()) {
        await mysqlPaymentRepository.createPendingPayment(transactionId, productId, {
          amount,
          buyerPhone: req.body.customer_phone || null,
          buyerEmail: req.body.customer_email || null,
        });
      }
      return res.json({
        success: true,
        payment_url: result.paymentUrl,
        transaction_id: transactionId,
        amount,
      });
    }

    return res.status(400).json({
      success: false,
      message: result.message || 'Erreur initialisation paiement',
    });
  } catch (err) {
    console.error('[ProductPayment] Initiate error:', err);
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// GET /api/v1/product-payments/:productId/check?tx_id=xxx
// ou  /api/v1/product-payments/:productId/check?buyer_phone=xxx (sans tx_id, pour
// reconnaître un acheteur qui a déjà payé depuis un autre appareil/navigateur)
router.get('/:productId/check', async (req, res) => {
  const { productId } = req.params;
  const { tx_id, buyer_phone, buyer_email } = req.query;

  if (!tx_id && !buyer_phone && !buyer_email) {
    return res.status(400).json({ success: false, message: 'tx_id ou coordonnées requis' });
  }

  try {
    if (!isMysql()) {
      return res.status(400).json({ success: false, message: 'Fonctionnalité non disponible' });
    }

    const product = await mysqlProductRepository.findProductById(productId);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Denrée introuvable' });
    }

    const seller = {
      nom: product.vendeur?.nom || null,
      email: product.vendeur?.email || null,
      contact: product.vendeur?.contact || null,
      fermeNom: product.vendeur?.fermeNom || null,
      adresse: product.vendeur?.adresse || null,
      typeExploitation: product.vendeur?.description || null,
    };

    // Pas de tx_id : on reconnaît (ou pas) un acheteur déjà payé, indépendamment de
    // l'appareil. Deux sources : la contact_request (créée seulement si le vendeur a
    // un numéro renseigné) et product_payments directement (capturé dès l'initiation,
    // donc toujours présent si le paiement a réellement abouti).
    if (!tx_id) {
      const [priorContact, priorPayment] = await Promise.all([
        mysqlContactRequestRepository.findByProductAndBuyer(productId, { phone: buyer_phone, email: buyer_email }),
        mysqlPaymentRepository.findPaidByProductAndBuyer(productId, { phone: buyer_phone, email: buyer_email }),
      ]);
      if (!priorContact && !priorPayment) return res.json({ success: false, paid: false });
      return res.json({ success: true, paid: true, seller });
    }

    let payment = await mysqlPaymentRepository.checkPaymentForProduct(tx_id, productId);

    // Filet de sécurité : si le webhook n'a pas (encore) marqué le paiement comme
    // payé — retard de finalisation côté CinetPay, notification jamais reçue — on
    // re-vérifie une fois en direct plutôt que de bloquer l'acheteur indéfiniment
    // alors que le paiement a réellement abouti.
    if (payment && payment.status !== 'paid') {
      try {
        const providerId = await paymentTransactions.getProvider(tx_id);
        const verifyResult = await paymentService.checkPayment(providerId, tx_id);
        if (verifyResult.accepted) {
          await mysqlPaymentRepository.markAsPaid(tx_id);
          payment = { ...payment, status: 'paid' };
        }
      } catch (_) { /* re-vérification best-effort — on retombe sur le statut DB */ }
    }

    if (!payment || payment.status !== 'paid') {
      return res.json({ success: false, paid: false });
    }

    // Push "Paiement confirmé" à l'acheteur — ciblé sur l'utilisateur connecté
    // qui appelle ce /check (le mobile envoie systématiquement son Bearer token),
    // plutôt que par buyer_phone qui n'est pas toujours transmis par le client mobile.
    const buyerDecoded = optionalAuth(req);
    if (buyerDecoded?.id) {
      sendPushToUser(buyerDecoded.id, {
        title: 'Paiement confirmé',
        body: `Vous avez maintenant accès aux coordonnées du vendeur pour "${product.nom}".`,
        data: { type: 'payment_confirmed', productId },
      }).catch(() => {});
    }

    // Envoyer WhatsApp au vendeur (une seule fois par paiement — scopé par transaction,
    // pas par numéro de vendeur, sinon un 2e acheteur payant pour le même vendeur
    // pendant qu'une 1re demande est encore "pending" ne serait jamais notifié)
    if (seller.contact) {
      const existing = await mysqlContactRequestRepository.findByPaymentId(tx_id);
      if (!existing) {
        await mysqlContactRequestRepository.ensureTables();
        await mysqlContactRequestRepository.createContactRequest({
          paymentId: tx_id,
          productId,
          productNom: product.nom,
          sellerId: product.sellerId,
          sellerPhone: seller.contact,
          buyerPhone: buyer_phone || null,
          buyerEmail: buyer_email || null,
        });

         // Confirmation WhatsApp + Email à l'acheteur
         if (buyer_phone) {
           const confirmMsg =
             `*VivriMarket* — Paiement reçu !\n\n` +
             `Merci pour votre paiement pour la denrée :\n` +
             `*${product.nom}*\n\n` +
             `Le vendeur a *24 heures* pour confirmer sa disponibilité.\n` +
             `Vous serez notifié ici dès sa réponse.\n\n` +
             `— VivriMarket`;

           await notificationService.sendByPhone(
             buyer_phone,
             'Paiement confirmé',
             confirmMsg,
             { channels: ['whatsapp', 'email', 'inapp'] }
           ).catch(() => {});
         }

         const ferme = seller.fermeNom || seller.nom || 'vendeur';
         const msg =
           `*VivriMarket* — Nouveau contact !\n\n` +
           `Bonjour *${ferme}* \n\n` +
           `Un acheteur est intéressé par votre denrée :\n` +
           `*${product.nom}*\n\n` +
           `Répondez *OUI* pour confirmer votre disponibilité.\n` +
           `Vous avez *24 heures* pour répondre.\n\n` +
           `_Sans réponse, votre étale sera suspendu et l'acheteur remboursé._\n` +
           `— VivriMarket`;

         await notificationService.sendByPhone(
           seller.contact,
           'Nouvel acheteur intéressé',
           msg,
           { channels: ['whatsapp', 'email', 'inapp'] }
         ).catch(console.error);

         // Push "Intérêt" au vendeur — ciblé sur sellerId directement (connu via
         // le produit), indépendamment de si son numéro est enregistré ou non.
         sendPushToUser(product.sellerId, {
           title: 'Quelqu\'un s\'intéresse à votre produit',
           body: `Un acheteur vient de débloquer vos coordonnées pour "${product.nom}".`,
           data: { type: 'buyer_interest', productId },
         }).catch(() => {});
      }
    }

    return res.json({ success: true, paid: true, seller });
  } catch (err) {
    console.error('[ProductPayment] Check error:', err);
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

module.exports = router;
