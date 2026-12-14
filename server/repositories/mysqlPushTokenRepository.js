const { randomUUID } = require('crypto');
const { getMysqlPool } = require('../config/mysql');

// Un même token peut être ré-enregistré (reconnexion, réinstallation) — upsert sur
// le token lui-même (UNIQUE) plutôt que d'accumuler des doublons pour un même appareil.
const registerToken = async (userId, token, platform) => {
  const pool = getMysqlPool();
  const id = randomUUID();
  await pool.query(
    `INSERT INTO push_tokens (id, user_id, token, platform)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), platform = VALUES(platform), updated_at = NOW()`,
    [id, userId, token, platform || null],
  );
};

const removeToken = async (token) => {
  const pool = getMysqlPool();
  await pool.query('DELETE FROM push_tokens WHERE token = ?', [token]);
};

const getTokensForUser = async (userId) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query('SELECT token FROM push_tokens WHERE user_id = ?', [userId]);
  return rows.map((r) => r.token);
};

const getTokensForUsers = async (userIds) => {
  if (!userIds.length) return [];
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT token FROM push_tokens WHERE user_id IN (${userIds.map(() => '?').join(',')})`,
    userIds,
  );
  return rows.map((r) => r.token);
};

module.exports = { registerToken, removeToken, getTokensForUser, getTokensForUsers };
