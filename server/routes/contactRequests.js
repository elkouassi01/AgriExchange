const express = require('express');
const router = express.Router();
const cron = require('node-cron');
const repo = require('../repositories/mysqlContactRequestRepository');
const { protect, authorize } = require('../middlewares/auth');
const { processExpiredContacts } = require('../services/contactService');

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

// ─── Route admin : liste des remboursements à effectuer ──────────────────────
router.get('/pending-refunds', protect, authorize(['admin']), async (req, res) => {
  try {
    const refunds = await repo.getPendingRefunds();
    return res.json({ success: true, data: refunds });
  } catch (err) {
    console.error('[ContactRequest] pending-refunds error:', err.message);
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// Route admin : marquer un remboursement comme effectué
router.post('/:id/mark-refunded', protect, authorize(['admin']), async (req, res) => {
  try {
    await repo.markRefunded(req.params.id);
    return res.json({ success: true, message: 'Remboursement enregistré' });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// Route admin : réactiver un vendeur après paiement pénalité
router.post('/:sellerId/reactivate', protect, authorize(['admin']), async (req, res) => {
  try {
    const { getMysqlPool } = require('../config/mysql');
    const pool = getMysqlPool();
    await pool.query(
      `UPDATE users SET suspended = 0, penalty_amount = 0, suspended_at = NULL WHERE id = ?`,
      [req.params.sellerId]
    );
    return res.json({ success: true, message: 'Vendeur réactivé' });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

module.exports = router;
module.exports.startContactRequestCron = startContactRequestCron;
