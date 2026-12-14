const express = require('express');
const router = express.Router();
const chatController = require('../controllers/chatController');
const { protect } = require('../middlewares/auth');
const msgRepo = require('../repositories/mysqlMessageRepository');

// Envoyer un message (REST fallback)
router.post('/send', protect, chatController.envoyerMessage);

// IMPORTANT : ces routes littérales doivent être déclarées AVANT la route générique
// '/:produitId/:autreUserId' plus bas — Express matche dans l'ordre de déclaration,
// et ce pattern à 2 segments capturait silencieusement /conversation/:id,
// /conversations/list et /unread/count (ex: produitId="unread", autreUserId="count"),
// les détournant vers chatController.lireMessages au lieu de leur propre handler.

// Historique entre deux utilisateurs (sans produit)
router.get('/conversation/:otherUserId', protect, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const messages = await msgRepo.getConversationMessages(userId, req.params.otherUserId);
    res.json({ success: true, messages });
  } catch (err) {
    console.error('[chat/conversation]', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// Liste des conversations
router.get('/conversations/list', protect, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const conversations = await msgRepo.getConversations(userId);
    res.json({ success: true, conversations });
  } catch (err) {
    console.error('[chat/conversations/list]', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// Nombre de messages non lus
router.get('/unread/count', protect, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const count = await msgRepo.getUnreadCount(userId);
    res.json({ count });
  } catch (err) {
    console.error('[chat/unread/count]', err);
    res.status(500).json({ count: 0 });
  }
});

// Marquer une conversation comme lue
router.post('/read/:otherUserId', protect, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    await msgRepo.markConversationAsRead(userId, req.params.otherUserId);
    res.json({ success: true });
  } catch (err) {
    console.error('[chat/read]', err);
    res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// Historique par produit (ancienne API, conservée) — générique, doit rester en dernier.
router.get('/:produitId/:autreUserId', protect, chatController.lireMessages);

module.exports = router;
