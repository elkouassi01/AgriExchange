// routes/cinetpayNotify.js
// Webhook CinetPay — appelé par CinetPay après chaque paiement
// IMPORTANT (doc CinetPay) : ne jamais faire confiance au statut dans le payload.
// Toujours re-vérifier via GET /v1/payment/{merchantTransactionId} avant d'agir.
const express = require('express');
const router = express.Router();
const { randomUUID } = require('crypto');
const paymentService = require('../utils/paymentService');
const paymentTransactions = require('../utils/paymentTransactions');
const mysqlPaymentRepository = require('../repositories/mysqlPaymentRepository');
const mysqlUserRepository = require('../repositories/mysqlUserRepository');
const { getMysqlPool } = require('../config/mysql');
const { resolveRegistrationTarget } = require('../utils/registrationHelpers');

// Crée la table pending_registrations si absente (auto-migrate)
let tableReady = false;
async function ensurePendingTable() {
  if (tableReady) return;
  const pool = getMysqlPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pending_registrations (
      id               INT AUTO_INCREMENT PRIMARY KEY,
      transaction_id   VARCHAR(100) NOT NULL UNIQUE,
      nom              VARCHAR(100) NOT NULL,
      email            VARCHAR(150) NOT NULL,
      mot_de_passe     VARCHAR(255) NOT NULL,
      contact          VARCHAR(30)  NOT NULL,
      role             VARCHAR(20)  DEFAULT 'agriculteur',
      formule          VARCHAR(20)  DEFAULT 'BLEU',
      ferme_nom        VARCHAR(100) NULL,
      localisation     VARCHAR(200) NULL,
      type_exploitation VARCHAR(100) NULL,
      surface          VARCHAR(100) NULL,
      description      TEXT         NULL,
      amount           INT          NOT NULL DEFAULT 0,
      status           ENUM('pending','completed','failed') DEFAULT 'pending',
      created_at       TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
      expires_at       TIMESTAMP    NULL,
      INDEX idx_tx  (transaction_id),
      INDEX idx_email (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  tableReady = true;
}

// Monté sur /api/v1/cinetpay-notify (server.js) : '/' est l'URL réelle donnée à CinetPay.
// L'ancien chemin doublé (/api/v1/cinetpay-notify/cinetpay-notify) reste servi par compatibilité.
router.post(['/', '/cinetpay-notify'], async (req, res) => {
  // CinetPay exige une réponse 200 rapide — on répond avant de traiter
  res.status(200).send('OK');

  try {
    const txId = req.body.transaction_id || req.body.cpm_trans_id;
    if (!txId) {
      console.warn('[CinetPay Notify] Payload sans transaction_id');
      return;
    }

    console.log('[CinetPay Notify] Vérification →', txId);

    // Re-vérification obligatoire via l'API CinetPay (sécurité)
    let result;
    try {
      const providerId = await paymentTransactions.getProvider(txId);
      result = await paymentService.checkPayment(providerId, txId);
    } catch (e) {
      console.error('[CinetPay Notify] Échec checkPayment:', e.message);
      return;
    }

    const paid = result.accepted;
    console.log('[CinetPay Notify]', txId, '→', result.raw?.status, paid ? 'PAYÉ' : 'NON PAYÉ');

    if (!paid) return;

    // Marquer le paiement produit si existant
    try {
      await mysqlPaymentRepository.markAsPaid(txId);
    } catch (_) {}

    // Compléter l'inscription en attente si elle existe
    await ensurePendingTable();
    const pool = getMysqlPool();

    const [[reg]] = await pool.query(
      `SELECT * FROM pending_registrations WHERE transaction_id = ? AND status = 'pending' LIMIT 1`,
      [txId]
    );

    if (!reg) return;

    // L'e-mail peut déjà exister. Deux cas très différents :
    //  - inscription abandonnée (OTP jamais saisi, jamais connecté) → on la reprend : le paiement
    //    prouve la démarche, le compte est validé et reçoit son abonnement ;
    //  - vrai compte (vérifié / déjà utilisé) → on ne touche à rien, l'inscription est close.
    const [existing] = await pool.query(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [reg.email]
    );

    let userId;
    if (existing.length > 0) {
      const target = await resolveRegistrationTarget(reg.email, reg.contact);
      const reclaimed = !target.conflict && target.reusable
        && await mysqlUserRepository.reclaimUnverifiedUser(target.reusable.id, {
          nom: reg.nom,
          email: reg.email,
          motDePasse: reg.mot_de_passe, // déjà haché à l'initiation du paiement
          contact: reg.contact,
          role: reg.role || 'agriculteur',
          fermeNom: reg.ferme_nom,
          localisation: reg.localisation,
          typeExploitation: reg.type_exploitation,
          surface: reg.surface,
          description: reg.description,
        });

      if (!reclaimed) {
        await pool.query(
          `UPDATE pending_registrations SET status = 'completed' WHERE transaction_id = ?`,
          [txId]
        );
        console.log('[CinetPay Notify] Email déjà utilisé, inscription marquée complète:', reg.email);
        return;
      }

      userId = target.reusable.id;
      await mysqlUserRepository.markUserVerified(userId);
      console.log('[CinetPay Notify] Inscription abandonnée reprise après paiement:', reg.email);
    } else {
      userId = randomUUID();
      await pool.query(
        `INSERT INTO users
         (id, nom, email, mot_de_passe, contact, role, ferme_nom, localisation,
          type_exploitation, surface, description, is_verified, est_actif, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, NOW())`,
        [
          userId,
          reg.nom,
          reg.email,
          reg.mot_de_passe,
          reg.contact,
          reg.role || 'agriculteur',
          reg.ferme_nom   || null,
          reg.localisation || null,
          reg.type_exploitation || null,
          reg.surface     || null,
          reg.description || null,
        ]
      );
    }

    // Activer l'abonnement — réservé aux agriculteurs (les consommateurs n'ont plus
    // de formule payante depuis le passage au paiement à l'unité pour débloquer un
    // contact vendeur, cf. productPayments.js). Écrit dans user_subscriptions, la
    // table que le reste du code vérifie réellement (éligibilité sponsoring) —
    // l'ancienne requête visait `abonnements` avec des noms de colonnes inexistants
    // (user_id/date_fin/statut au lieu de utilisateur_id/date_expiration/status) et
    // échouait silencieusement à chaque fois.
    if (reg.formule && reg.role === 'agriculteur') {
      const durations = { BLEU: 1, GOLD: 3, PLATINUM: 6 };
      const months = durations[reg.formule] || 1;
      const dateDebut = new Date();
      const dateFin = new Date();
      dateFin.setMonth(dateFin.getMonth() + months);

      await mysqlUserRepository.updateUserSubscription(userId, {
        formule: reg.formule,
        dateDebut,
        dateFin,
        montant: reg.amount || 0,
        statut: 'actif',
      }).catch((e) => console.error('[CinetPay Notify] Erreur activation abonnement:', e.message));
    }

    await pool.query(
      `UPDATE pending_registrations SET status = 'completed' WHERE transaction_id = ?`,
      [txId]
    );

    console.log('[CinetPay Notify] Utilisateur créé:', reg.email, '| rôle:', reg.role, '| formule:', reg.formule);
  } catch (err) {
    console.error('[CinetPay Notify] Erreur:', err.message);
  }
});

module.exports = router;
