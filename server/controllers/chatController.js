const mysqlMessageRepository = require('../repositories/mysqlMessageRepository');
const mysqlUserRepository = require('../repositories/mysqlUserRepository');
const { sendPushToUser } = require('../utils/pushNotificationService');
const chatService = require('../services/chatService');

exports.envoyerMessage = async (req, res) => {
  try {
    const { produitId, receiverId, texte } = req.body;
    const senderId = req.user.id || req.user._id;

    // produitId est optionnel — une conversation générale (hors fiche produit) n'en a
    // pas, comme pour l'event socket 'send_message' équivalent (server/server.js).
    if (!receiverId || !texte) {
      return res.status(400).json({ success: false, error: "Données manquantes (receiverId, texte)" });
    }

    const payload = {
      senderId,
      receiverId,
      produitId: produitId || null,
      texte,
    };

    // Via le service de messagerie (émission socket + relais WhatsApp des contacts payés)
    const message = await chatService.send(payload);

    mysqlUserRepository.findUserById(senderId).then((sender) => {
      sendPushToUser(receiverId, {
        title: `${sender?.nom || 'Nouveau message'}`,
        body: texte.slice(0, 120),
        data: { type: 'new_message', otherUserId: senderId },
      }).catch(() => {});
    }).catch(() => {});

    return res.status(201).json({ success: true, message });
  } catch (error) {
    console.error("Erreur envoi message:", error);
    return res.status(500).json({ success: false, error: "Erreur serveur lors de l'envoi du message" });
  }
};

exports.lireMessages = async (req, res) => {
  try {
    const { produitId, autreUserId } = req.params;
    const userId = req.user.id || req.user._id;

    const messages = await mysqlMessageRepository.getMessages(produitId, userId, autreUserId);

    return res.json({ success: true, messages });
  } catch (error) {
    console.error("Erreur récupération messages:", error);
    return res.status(500).json({ success: false, error: "Erreur serveur lors de la récupération des messages" });
  }
};