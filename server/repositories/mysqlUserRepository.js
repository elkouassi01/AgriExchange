const { randomUUID } = require('crypto');
const { getMysqlPool } = require('../config/mysql');

const mapUserRow = (row) => {
  if (!row) return null;
  return {
    id: row.id,
    _id: row.id,
    nom: row.nom,
    email: row.email,
    motDePasse: row.mot_de_passe,
    contact: row.contact,
    role: row.role,
    fermeNom: row.ferme_nom,
    localisation: row.localisation,
    typeExploitation: row.type_exploitation,
    surface: row.surface,
    description: row.description,
    photo: row.photo || null,
    latitude: row.latitude ? parseFloat(row.latitude) : null,
    longitude: row.longitude ? parseFloat(row.longitude) : null,
    otp: row.otp,
    otpExpire: row.otp_expire,
    isVerified: Boolean(row.is_verified),
    estActif: Boolean(row.est_actif),
    suspended: Boolean(row.suspended || 0),
    suspendedAt: row.suspended_at || null,
    compteLeger: Boolean(row.compte_leger || 0),
    derniereConnexion: row.derniere_connexion,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    abonnement: row.sub_formule ? {
      formule: row.sub_formule,
      status: row.sub_status,
      dateExpiration: row.sub_date_expiration,
    } : null,
  };
};

const mapSubscriptionRow = (row) => {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    formule: row.formule,
    dateDebut: row.date_debut,
    dateFin: row.date_fin,
    montant: Number(row.montant || 0),
    statut: row.statut,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const findUserByEmail = async (email) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query('SELECT * FROM users WHERE email = ? LIMIT 1', [email.toLowerCase()]);
  return mapUserRow(rows[0]);
};

const findUserByContact = async (contact) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query('SELECT * FROM users WHERE contact = ? LIMIT 1', [contact]);
  return mapUserRow(rows[0]);
};

// Retrouve un utilisateur par numéro quel que soit son format en base (+225 07 79…, 2250779…)
const findUserByNormalizedContact = async (digits) => {
  if (!digits) return null;
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    "SELECT * FROM users WHERE REGEXP_REPLACE(contact, '[^0-9]', '') = ? ORDER BY created_at ASC LIMIT 1",
    [String(digits)]
  );
  return mapUserRow(rows[0]);
};

// Tous les comptes portant ce numéro (le format en base peut différer d'un compte à l'autre)
const findUsersByNormalizedContact = async (digits) => {
  if (!digits) return [];
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    "SELECT * FROM users WHERE REGEXP_REPLACE(contact, '[^0-9]', '') = ? ORDER BY created_at ASC",
    [String(digits)]
  );
  return rows.map(mapUserRow);
};

// Compte léger : créé au paiement d'un contact par un visiteur. E-mail non délivrable,
// mot de passe inconnu de tous : il s'active par « Mot de passe oublié » (OTP WhatsApp).
const createLightUser = async ({ nom, contactDigits, passwordHash }) => {
  const pool = getMysqlPool();
  const id = randomUUID();
  await pool.query(
    `INSERT INTO users (id, nom, email, mot_de_passe, contact, role, is_verified, compte_leger)
     VALUES (?, ?, ?, ?, ?, 'consommateur', 0, 1)`,
    [id, String(nom).slice(0, 50), `${contactDigits}@compte-leger.invalid`, passwordHash, `+${contactDigits}`]
  );
  return findUserById(id);
};

// Compte non vérifié portant le numéro d'un acheteur : converti en compte léger
const convertToLightUser = async (id, { nom, contactDigits, passwordHash }) => {
  const pool = getMysqlPool();
  await pool.query(
    `UPDATE users SET nom = ?, email = ?, mot_de_passe = ?, compte_leger = 1, otp = NULL, otp_expire = NULL
     WHERE id = ? AND is_verified = 0 AND role <> 'admin'`,
    [String(nom).slice(0, 50), `${contactDigits}@compte-leger.invalid`, passwordHash, id]
  );
  return findUserById(id);
};

const activateLightUser = async (id) => {
  const pool = getMysqlPool();
  await pool.query('UPDATE users SET compte_leger = 0, is_verified = 1 WHERE id = ?', [id]);
};

const findUserById = async (id) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  return mapUserRow(rows[0]);
};

const updateUserLastLogin = async (id) => {
  const pool = getMysqlPool();
  await pool.query('UPDATE users SET derniere_connexion = NOW() WHERE id = ?', [id]);
};

const updateUserOtp = async (id, otp, otpExpire) => {
  const pool = getMysqlPool();
  await pool.query('UPDATE users SET otp = ?, otp_expire = ? WHERE id = ?', [otp, otpExpire, id]);
};

const markUserVerified = async (id) => {
  const pool = getMysqlPool();
  await pool.query(
    'UPDATE users SET is_verified = 1, otp = NULL, otp_expire = NULL WHERE id = ?',
    [id]
  );
};

const getActiveSubscriptionForUser = async (userId) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    'SELECT * FROM user_subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
    [userId]
  );
  return mapSubscriptionRow(rows[0]);
};

const countMonthlyViews = async (userId) => {
  const pool = getMysqlPool();
  const monthKey = new Date().toISOString().slice(0, 7);
  const [rows] = await pool.query(
    'SELECT COUNT(*) AS total FROM product_views WHERE user_id = ? AND month_key = ?',
    [userId, monthKey]
  );
  return parseInt(rows[0]?.total || 0, 10);
};

const createProductView = async (userId, productId) => {
  const pool = getMysqlPool();
  const monthKey = new Date().toISOString().slice(0, 7);
  const id = randomUUID();
  await pool.query(
    'INSERT INTO product_views (id, user_id, product_id, month_key) VALUES (?, ?, ?, ?)',
    [id, userId, productId, monthKey]
  );
};

const createUser = async (data) => {
  const pool = getMysqlPool();
  const id = randomUUID();
  await pool.query(
    `INSERT INTO users (
      id, nom, email, mot_de_passe, contact, role,
      ferme_nom, localisation, type_exploitation, surface, description, is_verified
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      data.nom,
      data.email.toLowerCase(),
      data.motDePasse,
      data.contact,
      data.role || 'consommateur',
      data.fermeNom || null,
      data.localisation || null,
      data.typeExploitation || null,
      data.surface || null,
      data.description || null,
      data.isVerified ? 1 : 0,
    ]
  );
  return findUserById(id);
};

// Grâce à la contrainte UNIQUE(user_id) (voir dbMigrations.ensureUserSubscriptionsUnique),
// cet upsert est atomique côté MySQL — plus besoin de SELECT-puis-transaction, qui
// laissait une fenêtre de race entre deux requêtes concurrentes.
// Reprend, pour une nouvelle inscription, un compte créé mais jamais validé
// (OTP non saisi) : même ligne, nouvelles données. La garde du WHERE rend l'opération
// atomique — un compte vérifié ou déjà connecté n'est jamais touché. Renvoie true si repris.
const reclaimUnverifiedUser = async (id, data) => {
  const pool = getMysqlPool();
  const [result] = await pool.query(
    `UPDATE users SET
       nom = ?, email = ?, mot_de_passe = ?, contact = ?, role = ?,
       ferme_nom = ?, localisation = ?, type_exploitation = ?, surface = ?, description = ?,
       otp = NULL, otp_expire = NULL, compte_leger = 0
     WHERE id = ? AND is_verified = 0 AND derniere_connexion IS NULL AND role <> 'admin' AND compte_leger = 0`,
    [
      data.nom,
      data.email.toLowerCase(),
      data.motDePasse,
      data.contact,
      data.role || 'consommateur',
      data.fermeNom || null,
      data.localisation || null,
      data.typeExploitation || null,
      data.surface || null,
      data.description || null,
      id,
    ]
  );
  if (result.affectedRows === 0) return false;
  // Un ancien abonnement d'une inscription agriculteur abandonnée ne doit pas suivre un compte consommateur
  if ((data.role || 'consommateur') === 'consommateur') {
    await pool.query('DELETE FROM user_subscriptions WHERE user_id = ?', [id]);
  }
  return true;
};

const updateUserSubscription = async (userId, subscriptionData) => {
  const pool = getMysqlPool();
  const subId = randomUUID();
  await pool.query(
    `INSERT INTO user_subscriptions (id, user_id, formule, date_debut, date_fin, montant, statut)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       formule = VALUES(formule), date_debut = VALUES(date_debut), date_fin = VALUES(date_fin),
       montant = VALUES(montant), statut = VALUES(statut)`,
    [
      subId,
      userId,
      subscriptionData.formule,
      subscriptionData.dateDebut,
      subscriptionData.dateFin,
      subscriptionData.montant,
      subscriptionData.statut,
    ]
  );
};

const listUsers = async (filters = {}, pagination = {}) => {
  const pool = getMysqlPool();
  const { page = 1, limit = 10, role, search } = pagination;

  let query = `
    SELECT u.*,
      a.formule        AS sub_formule,
      a.status         AS sub_status,
      a.date_expiration AS sub_date_expiration
    FROM users u
    LEFT JOIN abonnements a ON a.utilisateur_id = u.id
      AND a.id = (
        SELECT id FROM abonnements
        WHERE utilisateur_id = u.id
        ORDER BY date_debut DESC LIMIT 1
      )
    WHERE 1 = 1
  `;
  const values = [];

  if (role) {
    query += ' AND u.role = ?';
    values.push(role);
  }

  if (search) {
    query += ' AND (u.nom LIKE ? OR u.email LIKE ?)';
    values.push(`%${search}%`, `%${search}%`);
  }

  query += ' ORDER BY u.created_at DESC LIMIT ? OFFSET ?';
  values.push(limit, (page - 1) * limit);

  const [rows] = await pool.query(query, values);
  return rows.map(mapUserRow);
};

const countUsers = async (filters = {}) => {
  const pool = getMysqlPool();
  let query = 'SELECT COUNT(*) AS total FROM users WHERE 1 = 1';
  const values = [];

  if (filters.role) {
    query += ' AND role = ?';
    values.push(filters.role);
  }

  const [rows] = await pool.query(query, values);
  return parseInt(rows[0].total, 10);
};

const deleteUser = async (id) => {
  const pool = getMysqlPool();
  const [result] = await pool.query('DELETE FROM users WHERE id = ?', [id]);
  return result.affectedRows > 0;
};

const updateUserPassword = async (id, hashedPassword) => {
  const pool = getMysqlPool();
  await pool.query(
    'UPDATE users SET mot_de_passe = ?, otp = NULL, otp_expire = NULL WHERE id = ?',
    [hashedPassword, id]
  );
};

const updateUserLocation = async (id, latitude, longitude) => {
  const pool = getMysqlPool();
  await pool.query(
    'UPDATE users SET latitude = ?, longitude = ?, updated_at = NOW() WHERE id = ?',
    [latitude, longitude, id]
  );
};

const getAdmins = async () => {
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    "SELECT id, nom, contact FROM users WHERE role = 'admin' AND est_actif = 1"
  );
  return rows;
};

module.exports = {
  findUserByEmail,
  findUserByContact,
  findUserByNormalizedContact,
  findUsersByNormalizedContact,
  createLightUser,
  convertToLightUser,
  activateLightUser,
  findUserById,
  updateUserLastLogin,
  updateUserOtp,
  markUserVerified,
  getActiveSubscriptionForUser,
  countMonthlyViews,
  createProductView,
  createUser,
  reclaimUnverifiedUser,
  updateUserSubscription,
  listUsers,
  countUsers,
  deleteUser,
  getAdmins,
  updateUserPassword,
  updateUserLocation,
};
