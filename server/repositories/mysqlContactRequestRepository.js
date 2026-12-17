const { getMysqlPool } = require('../config/mysql');

let tableReady = false;

const ensureTables = async () => {
  if (tableReady) return;
  const pool = getMysqlPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS contact_requests (
      id            CHAR(36)     NOT NULL,
      payment_id    VARCHAR(100) NOT NULL,
      product_id    VARCHAR(100) NOT NULL,
      seller_id     CHAR(36)     NOT NULL,
      product_nom   VARCHAR(100),
      seller_phone  VARCHAR(30)  NOT NULL,
      buyer_phone   VARCHAR(30),
      buyer_email   VARCHAR(150),
      status        ENUM('pending','responded','expired','refunded') DEFAULT 'pending',
      created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at    DATETIME     NOT NULL,
      responded_at  DATETIME     NULL,
      refunded_at   DATETIME     NULL,
      PRIMARY KEY (id),
      INDEX idx_status_expires (status, expires_at),
      INDEX idx_seller_id (seller_id),
      INDEX idx_payment_id (payment_id)
    )
  `);

  // Ajouter colonnes suspension sur users si absentes (vérification individuelle)
  const [c1] = await pool.query(`SHOW COLUMNS FROM users LIKE 'suspended'`);
  if (c1.length === 0) {
    await pool.query(`ALTER TABLE users ADD COLUMN suspended TINYINT(1) NOT NULL DEFAULT 0`);
    console.log('[DB] Colonne suspended ajoutée à users');
  }
  const [c2] = await pool.query(`SHOW COLUMNS FROM users LIKE 'penalty_amount'`);
  if (c2.length === 0) {
    await pool.query(`ALTER TABLE users ADD COLUMN penalty_amount DECIMAL(10,2) NOT NULL DEFAULT 0`);
    console.log('[DB] Colonne penalty_amount ajoutée à users');
  }
  const [c3] = await pool.query(`SHOW COLUMNS FROM users LIKE 'suspended_at'`);
  if (c3.length === 0) {
    await pool.query(`ALTER TABLE users ADD COLUMN suspended_at DATETIME NULL`);
    console.log('[DB] Colonne suspended_at ajoutée à users');
  }

  const [c4] = await pool.query(`SHOW COLUMNS FROM contact_requests LIKE 'buyer_email'`);
  if (c4.length === 0) {
    await pool.query(`ALTER TABLE contact_requests ADD COLUMN buyer_email VARCHAR(150) NULL`);
    console.log('[DB] Colonne buyer_email ajoutée à contact_requests');
  }

  tableReady = true;
};

const { randomUUID } = require('crypto');

const createContactRequest = async ({ paymentId, productId, productNom, sellerId, sellerPhone, buyerPhone, buyerEmail }) => {
  await ensureTables();
  const pool = getMysqlPool();
  const id = randomUUID();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await pool.query(
    `INSERT INTO contact_requests
       (id, payment_id, product_id, product_nom, seller_id, seller_phone, buyer_phone, buyer_email, status, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [id, paymentId, productId, productNom, sellerId, sellerPhone, buyerPhone || null, buyerEmail || null, expiresAt]
  );
  return id;
};

const findPendingBySellerPhone = async (phone) => {
  const pool = getMysqlPool();
  const normalized = phone.replace(/\D/g, '');
  const [rows] = await pool.query(
    `SELECT * FROM contact_requests
     WHERE REPLACE(REPLACE(seller_phone, '+', ''), ' ', '') = ?
       AND status = 'pending'
       AND expires_at > NOW()
     ORDER BY created_at DESC LIMIT 1`,
    [normalized]
  );
  return rows[0] || null;
};

// Reconnaît un acheteur qui a déjà payé pour ce produit, indépendamment de
// l'appareil/navigateur utilisé (le localStorage côté client ne survit pas à un
// changement de navigateur ou une navigation privée) — recherche par téléphone
// et/ou email plutôt que par transaction_id.
const findByProductAndBuyer = async (productId, { phone, email }) => {
  await ensureTables();
  const pool = getMysqlPool();
  const conditions = [];
  const params = [productId];
  if (phone) {
    conditions.push(`REPLACE(REPLACE(buyer_phone, '+', ''), ' ', '') = ?`);
    params.push(phone.replace(/\D/g, ''));
  }
  if (email) {
    conditions.push('LOWER(buyer_email) = LOWER(?)');
    params.push(email.trim());
  }
  if (!conditions.length) return null;

  const [rows] = await pool.query(
    `SELECT * FROM contact_requests
     WHERE product_id = ? AND (${conditions.join(' OR ')})
     ORDER BY created_at DESC LIMIT 1`,
    params
  );
  return rows[0] || null;
};

// Utilisé pour l'idempotence par paiement (un acheteur = une transaction = une
// notification), contrairement à findPendingBySellerPhone qui regroupe par vendeur
// (utile côté webhook WhatsApp entrant, où seul le numéro du vendeur est connu).
const findByPaymentId = async (paymentId) => {
  await ensureTables();
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT * FROM contact_requests WHERE payment_id = ? LIMIT 1`,
    [paymentId]
  );
  return rows[0] || null;
};

const markResponded = async (id) => {
  const pool = getMysqlPool();
  await pool.query(
    `UPDATE contact_requests SET status = 'responded', responded_at = NOW() WHERE id = ?`,
    [id]
  );
};

const getExpiredPending = async () => {
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT cr.*, u.nom AS seller_nom, u.contact AS seller_contact
     FROM contact_requests cr
     JOIN users u ON u.id = cr.seller_id
     WHERE cr.status = 'pending' AND cr.expires_at < NOW()`
  );
  return rows;
};

const markExpired = async (id) => {
  const pool = getMysqlPool();
  await pool.query(
    `UPDATE contact_requests SET status = 'expired' WHERE id = ?`,
    [id]
  );
};

// Seul un contact échoué peut être remboursé, et une seule fois
const markRefunded = async (id) => {
  const pool = getMysqlPool();
  const [result] = await pool.query(
    `UPDATE contact_requests SET status = 'refunded', refunded_at = NOW() WHERE id = ? AND status = 'expired'`,
    [id]
  );
  return result.affectedRows > 0;
};

const suspendSeller = async (sellerId) => {
  const pool = getMysqlPool();
  await pool.query(
    `UPDATE users SET suspended = 1, suspended_at = NOW(), penalty_amount = penalty_amount + 300
     WHERE id = ?`,
    [sellerId]
  );
};

const getPendingRefunds = async () => {
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT cr.*, u.nom AS seller_nom, u.contact AS seller_phone_num,
            pp.amount AS montant_paye
     FROM contact_requests cr
     JOIN users u ON u.id = cr.seller_id
     LEFT JOIN product_payments pp ON pp.transaction_id = cr.payment_id
     WHERE cr.status = 'expired'
     ORDER BY cr.expires_at DESC`
  );
  return rows;
};

// ─── Contact payé relayé par WhatsApp ────────────────────────────────────────

// Crée le contact d'un paiement s'il n'existe pas encore (index unique uq_cr_payment).
// created=false quand un autre appel (webhook ou /check) l'a déjà créé.
const insertIfAbsent = async ({
  paymentId, productId, productNom, sellerId, sellerPhone, buyerId, buyerPhone, buyerEmail, amount, expiresAt,
}) => {
  await ensureTables();
  const pool = getMysqlPool();
  const [result] = await pool.query(
    `INSERT IGNORE INTO contact_requests
       (id, payment_id, product_id, product_nom, seller_id, seller_phone, buyer_id, buyer_phone, buyer_email, amount, status, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [randomUUID(), paymentId, String(productId), productNom ? String(productNom).slice(0, 100) : null, sellerId,
      sellerPhone, buyerId || null, buyerPhone || null, buyerEmail || null, amount, expiresAt]
  );
  const [rows] = await pool.query('SELECT id FROM contact_requests WHERE payment_id = ? LIMIT 1', [paymentId]);
  return { created: result.affectedRows > 0, id: rows[0] ? rows[0].id : null };
};

const findById = async (id) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query('SELECT * FROM contact_requests WHERE id = ? LIMIT 1', [id]);
  return rows[0] || null;
};

// Contact non remboursé le plus récent entre deux personnes (dans un sens ou dans l'autre)
const findOpenBetween = async (userA, userB) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT * FROM contact_requests
     WHERE status <> 'refunded'
       AND ((seller_id = ? AND buyer_id = ?) OR (seller_id = ? AND buyer_id = ?))
     ORDER BY created_at DESC LIMIT 1`,
    [userA, userB, userB, userA]
  );
  return rows[0] || null;
};

// Contact non remboursé le plus récent où cet utilisateur est acheteur ou vendeur
const findLatestOpenForUser = async (userId) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT * FROM contact_requests
     WHERE status <> 'refunded' AND (seller_id = ? OR buyer_id = ?)
     ORDER BY created_at DESC LIMIT 1`,
    [userId, userId]
  );
  return rows[0] || null;
};

// Le vendeur a écrit : tous les contacts en attente de ce couple deviennent des ventes
const markEstablished = async (sellerId, buyerId, via) => {
  const pool = getMysqlPool();
  const [result] = await pool.query(
    `UPDATE contact_requests SET status = 'responded', responded_at = NOW(), established_via = ?
     WHERE seller_id = ? AND buyer_id = ? AND status = 'pending'`,
    [via, sellerId, buyerId]
  );
  return result.affectedRows;
};

const hasSellerMessageSince = async (sellerId, buyerId, since) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    'SELECT 1 FROM messages WHERE sender_id = ? AND receiver_id = ? AND created_at >= ? LIMIT 1',
    [sellerId, buyerId, since]
  );
  return rows.length > 0;
};

// Échec du contact : statut + pénalité + suspension, d'un bloc. false si déjà traité.
const expireWithPenalty = async (id, sellerId, penalty) => {
  const conn = await getMysqlPool().getConnection();
  try {
    await conn.beginTransaction();
    const [res] = await conn.query(
      `UPDATE contact_requests SET status = 'expired', penalty_amount = ? WHERE id = ? AND status = 'pending'`,
      [penalty, id]
    );
    if (res.affectedRows === 0) {
      await conn.rollback();
      return false;
    }
    await conn.query(
      `UPDATE users SET penalty_amount = penalty_amount + ?, suspended = 1, suspended_at = NOW() WHERE id = ?`,
      [penalty, sellerId]
    );
    await conn.commit();
    return true;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
};

const getStats = async () => {
  await ensureTables();
  const pool = getMysqlPool();
  const [[row]] = await pool.query(
    `SELECT
       SUM(status = 'responded') AS established,
       SUM(status = 'pending')   AS pending,
       SUM(status = 'expired')   AS toRefund,
       SUM(status = 'refunded')  AS refunded,
       COALESCE(SUM(CASE WHEN status = 'responded' THEN amount END), 0) AS revenue
     FROM contact_requests`
  );
  const n = (v) => Number(v || 0);
  return { established: n(row.established), pending: n(row.pending), toRefund: n(row.toRefund), refunded: n(row.refunded), revenue: n(row.revenue) };
};

// Contacts échoués à rembourser, avec un drapeau si le vendeur a fini par écrire après l'échéance
const listToRefund = async () => {
  await ensureTables();
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT cr.id, cr.product_id, cr.product_nom, cr.amount, cr.penalty_amount, cr.created_at, cr.expires_at,
            cr.seller_id, s.nom AS seller_nom, s.ferme_nom AS seller_ferme_nom,
            cr.buyer_id, b.nom AS buyer_nom, COALESCE(b.contact, cr.buyer_phone) AS buyer_phone,
            COALESCE(cr.amount, pp.amount) AS montant_paye,
            EXISTS (SELECT 1 FROM messages m
                    WHERE m.sender_id = cr.seller_id AND m.receiver_id = cr.buyer_id
                      AND m.created_at >= cr.expires_at) AS seller_replied_late
     FROM contact_requests cr
     JOIN users s ON s.id = cr.seller_id
     LEFT JOIN users b ON b.id = cr.buyer_id
     LEFT JOIN product_payments pp ON pp.transaction_id = cr.payment_id
     WHERE cr.status = 'expired'
     ORDER BY cr.expires_at DESC`
  );
  return rows.map((r) => ({ ...r, seller_replied_late: Number(r.seller_replied_late) }));
};

// Acheteurs distincts ayant déjà payé pour débloquer le contact de ce vendeur —
// sert de proxy "intéressé par ce vendeur" pour la notif "nouvelle récolte"
// (voir routes/moderation.js), sans construire un vrai système de "suivi".
const getDistinctBuyerIdsForSeller = async (sellerId) => {
  await ensureTables();
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT DISTINCT u.id AS buyer_id
     FROM contact_requests cr
     JOIN users u
       ON (cr.buyer_email IS NOT NULL AND LOWER(u.email) = LOWER(cr.buyer_email))
       OR (cr.buyer_phone IS NOT NULL AND u.contact = cr.buyer_phone)
     WHERE cr.seller_id = ?`,
    [sellerId],
  );
  return rows.map((r) => r.buyer_id);
};

module.exports = {
  ensureTables,
  createContactRequest,
  findPendingBySellerPhone,
  findByPaymentId,
  findByProductAndBuyer,
  markResponded,
  getExpiredPending,
  markExpired,
  markRefunded,
  suspendSeller,
  getPendingRefunds,
  getDistinctBuyerIdsForSeller,
  insertIfAbsent,
  findById,
  findOpenBetween,
  findLatestOpenForUser,
  markEstablished,
  hasSellerMessageSince,
  expireWithPenalty,
  getStats,
  listToRefund,
};
