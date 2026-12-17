// Mémoire des messages WhatsApp relayés : quel message sortant appartient à quel contact,
// pour rattacher une réponse faite avec « Répondre » à la bonne conversation.
const { getMysqlPool } = require('../config/mysql');

const save = async (waMessageId, contactRequestId, recipientUserId) => {
  const pool = getMysqlPool();
  await pool.query(
    `INSERT IGNORE INTO whatsapp_relay_links (wa_message_id, contact_request_id, recipient_user_id) VALUES (?, ?, ?)`,
    [waMessageId, contactRequestId, recipientUserId]
  );
};

const find = async (waMessageId) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query('SELECT * FROM whatsapp_relay_links WHERE wa_message_id = ? LIMIT 1', [waMessageId]);
  return rows[0] || null;
};

module.exports = { save, find };
