const express = require('express');
const router = express.Router();
const { protect } = require('../middlewares/auth');
const pushTokenRepo = require('../repositories/mysqlPushTokenRepository');

// POST /api/v1/notifications/register-token — appelé au démarrage de l'app mobile
// et après connexion (le token Expo ne change pas avec l'utilisateur connecté sur
// un même appareil, mais on le rattache à chaque session pour rester à jour).
router.post('/register-token', protect, async (req, res) => {
  const { token, platform } = req.body;
  if (!token) {
    return res.status(400).json({ success: false, message: 'Token requis' });
  }
  try {
    const userId = req.user.id || req.user._id;
    await pushTokenRepo.registerToken(userId, token, platform);
    return res.json({ success: true });
  } catch (err) {
    console.error('[notifications/register-token]', err);
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

// POST /api/v1/notifications/unregister-token — appelé à la déconnexion pour ne
// plus notifier cet appareil une fois l'utilisateur déconnecté.
router.post('/unregister-token', protect, async (req, res) => {
  const { token } = req.body;
  if (!token) {
    return res.status(400).json({ success: false, message: 'Token requis' });
  }
  try {
    await pushTokenRepo.removeToken(token);
    return res.json({ success: true });
  } catch (err) {
    console.error('[notifications/unregister-token]', err);
    return res.status(500).json({ success: false, message: 'Erreur serveur' });
  }
});

module.exports = router;
