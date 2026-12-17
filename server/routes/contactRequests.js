const express = require('express');
const router = express.Router();
const cron = require('node-cron');
const repo = require('../repositories/mysqlContactRequestRepository');
const { protect, authorize } = require('../middlewares/auth');
const { processExpiredContacts } = require('../services/contactService');
const { refundContact, reactivateSeller } = require('../services/contactAdmin');

// ─── Tâche horaire : contacts sans réponse du vendeur après 72 h ──────────────
// (pénalité de 110 %, suspension, remboursement à faire par l'admin — voir contactService)
const startContactRequestCron = () => {
  cron.schedule('0 * * * *', async () => {
    console.log('[Cron] Vérification des demandes de contact expirées...');
    try {
      await processExpiredContacts();
    } catch (err) {
      console.error('[Cron] Erreur traitement expirés:', err.message);
    }
  });

  console.log('[Cron] Surveillance contact_requests démarrée (toutes les heures)');
};

// ─── Routes admin « Contacts & ventes » ──────────────────────────────────────
const adminOnly = [protect, authorize(['admin'])];
const serverError = (res, label, err) => {
  console.error(`[ContactRequest] ${label} :`, err.message);
  return res.status(500).json({ success: false, message: 'Erreur serveur' });
};

// Compteurs : contacts établis (= ventes), en attente, à rembourser, remboursés, chiffre d'affaires
router.get('/admin/stats', ...adminOnly, async (req, res) => {
  try {
    return res.json({ success: true, data: await repo.getStats() });
  } catch (err) { return serverError(res, 'stats', err); }
});

// Contacts échoués à rembourser (remboursement Mobile Money fait à la main par l'admin)
router.get('/pending-refunds', ...adminOnly, async (req, res) => {
  try {
    return res.json({ success: true, data: await repo.listToRefund() });
  } catch (err) { return serverError(res, 'pending-refunds', err); }
});

router.get('/admin/suspended-sellers', ...adminOnly, async (req, res) => {
  try {
    return res.json({ success: true, data: await repo.listSuspendedSellers() });
  } catch (err) { return serverError(res, 'suspended-sellers', err); }
});

router.post('/:id/mark-refunded', ...adminOnly, async (req, res) => {
  try {
    const { status, body } = await refundContact({ id: req.params.id, admin: req.user });
    return res.status(status).json(body);
  } catch (err) { return serverError(res, 'mark-refunded', err); }
});

// Réactiver un vendeur après paiement de sa pénalité
router.post('/:sellerId/reactivate', ...adminOnly, async (req, res) => {
  try {
    const { status, body } = await reactivateSeller({ sellerId: req.params.sellerId, admin: req.user });
    return res.status(status).json(body);
  } catch (err) { return serverError(res, 'reactivate', err); }
});

module.exports = router;
module.exports.startContactRequestCron = startContactRequestCron;
