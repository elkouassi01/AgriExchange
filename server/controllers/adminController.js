const bcrypt = require('bcryptjs');
const mysqlUserRepository = require('../repositories/mysqlUserRepository');
const mysqlTransactionRepository = require('../repositories/mysqlTransactionRepository');
const mysqlAbonnementRepository = require('../repositories/mysqlAbonnementRepository');
const mysqlPaymentRepository = require('../repositories/mysqlPaymentRepository');
const { getMysqlPool } = require('../config/mysql');
const auditLog = require('../repositories/mysqlAuditLogRepository');
const { isWhatsAppReady } = require('../utils/whatsappClient');
const { sendGeneric } = require('../utils/emailService');
const { parseEmailList } = require('../utils/emailList');
const { profileUpdateError } = require('../utils/profileErrors');
const tls = require('tls');

// Vérifie le certificat SSL via une vraie poignée de main TLS vers le domaine
// (reflète exactement ce qu'un visiteur reçoit), plutôt qu'une lecture de fichier
// sur le disque — évite les soucis de permissions et détecte aussi une mauvaise
// config Nginx qui servirait le mauvais certificat. C'est l'incident qu'on a eu
// (renouvellement Certbot silencieusement en échec) que ce contrôle aurait révélé
// immédiatement au lieu d'attendre qu'un visiteur le signale.
const checkSslCertificate = (host = process.env.SSL_CHECK_HOST || 'vivrimarket.com', port = 443) => {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const socket = tls.connect({ host, port, servername: host, timeout: 5000 }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      if (!cert || !cert.valid_to) {
        finish({ status: 'unknown', message: 'Certificat introuvable' });
        return;
      }
      const validTo = new Date(cert.valid_to);
      const daysRemaining = Math.ceil((validTo - Date.now()) / (1000 * 60 * 60 * 24));
      let status = 'ok';
      if (daysRemaining < 0) status = 'error';
      else if (daysRemaining <= 14) status = 'warning';
      finish({ status, host, validTo: validTo.toISOString(), daysRemaining });
    });
    socket.on('error', (err) => finish({ status: 'error', host, message: err.message }));
    socket.on('timeout', () => {
      socket.destroy();
      finish({ status: 'error', host, message: 'Timeout de connexion' });
    });
  });
};

// Ce que l'admin voit d'un utilisateur : jamais le mot de passe, ni le code OTP en cours
// (un admin, ou quiconque obtiendrait sa session, pourrait sinon valider un compte ou
// réinitialiser un mot de passe à la place de son titulaire).
const sanitizeUser = (user) => {
  if (!user) return null;
  // eslint-disable-next-line no-unused-vars
  const { motDePasse, mot_de_passe, otp, otpExpire, otp_expire, ...rest } = user;
  return rest;
};

// Cache memoire 5 minutes pour le dashboard (evite de recalculer a chaque visite)
const dashCache = { data: null, expiresAt: 0 };
const DASH_CACHE_TTL = 5 * 60 * 1000;

const getDashboardStats = async (req, res) => {
  const forceRefresh = req.query.refresh === '1';
  if (!forceRefresh && dashCache.data && Date.now() < dashCache.expiresAt) {
    return res.json(dashCache.data);
  }

  try {
    const pool = getMysqlPool();
    // `transactions` n'est écrite par aucun flux de paiement réel — mêmes vraies
    // sources que la page admin Transactions (voir buildTransactionsUnionSql).
    const unionSql = await buildTransactionsUnionSql(pool);

    // ── Utilisateurs : totaux + nouveaux ce mois ─────────────────────────
    const [[stats]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM users)                                                            AS total_users,
        (SELECT COUNT(*) FROM users WHERE role = 'agriculteur')                                AS total_farmers,
        (SELECT COUNT(*) FROM users WHERE role = 'consommateur')                               AS total_consumers,
        (SELECT COUNT(*) FROM users WHERE MONTH(created_at) = MONTH(NOW()) AND YEAR(created_at) = YEAR(NOW()))  AS new_users_month,
        (SELECT COUNT(*) FROM users WHERE role = 'agriculteur' AND MONTH(created_at) = MONTH(NOW()) AND YEAR(created_at) = YEAR(NOW())) AS new_farmers_month,
        (SELECT COUNT(*) FROM users WHERE role = 'consommateur' AND MONTH(created_at) = MONTH(NOW()) AND YEAR(created_at) = YEAR(NOW())) AS new_consumers_month,
        (SELECT COUNT(*) FROM user_subscriptions us JOIN users u ON u.id = us.user_id WHERE us.statut = 'actif' AND us.date_fin >= NOW() AND us.formule = 'BLEU'     AND u.role = 'agriculteur') AS active_subscriptions_bleu,
        (SELECT COUNT(*) FROM user_subscriptions us JOIN users u ON u.id = us.user_id WHERE us.statut = 'actif' AND us.date_fin >= NOW() AND us.formule = 'GOLD'     AND u.role = 'agriculteur') AS active_subscriptions_gold,
        (SELECT COUNT(*) FROM user_subscriptions us JOIN users u ON u.id = us.user_id WHERE us.statut = 'actif' AND us.date_fin >= NOW() AND us.formule = 'PLATINUM' AND u.role = 'agriculteur') AS active_subscriptions_platinum
    `);

    // ── Revenus + transactions par statut ─────────────────────────────────
    const [[txStats]] = await pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN statut='completed' THEN montant ELSE 0 END), 0) AS total_revenue,
        COALESCE(SUM(CASE WHEN statut='completed' AND MONTH(created_at)=MONTH(NOW()) AND YEAR(created_at)=YEAR(NOW()) THEN montant ELSE 0 END), 0) AS revenue_month,
        COALESCE(SUM(CASE WHEN statut='completed' AND MONTH(created_at)=MONTH(DATE_SUB(NOW(), INTERVAL 1 MONTH)) AND YEAR(created_at)=YEAR(DATE_SUB(NOW(), INTERVAL 1 MONTH)) THEN montant ELSE 0 END), 0) AS revenue_last_month,
        COUNT(*)                                             AS tx_total,
        COUNT(CASE WHEN statut='completed' THEN 1 END)       AS tx_completed,
        COUNT(CASE WHEN statut='pending'   THEN 1 END)       AS tx_pending,
        COUNT(CASE WHEN statut='failed'    THEN 1 END)       AS tx_failed,
        COUNT(CASE WHEN MONTH(created_at)=MONTH(NOW()) AND YEAR(created_at)=YEAR(NOW()) THEN 1 END) AS tx_month
      FROM (${unionSql}) AS all_tx
    `);
    const txCompleted = parseInt(txStats.tx_completed, 10);

    // ── Activité 6 derniers mois ─────────────────────────────────────────
    const [activityRows] = await pool.query(`
      SELECT
        MONTH(created_at) AS month,
        YEAR(created_at)  AS year,
        COUNT(*)          AS count,
        COALESCE(SUM(CASE WHEN statut='completed' THEN montant ELSE 0 END), 0) AS amount
      FROM (${unionSql}) AS all_tx
      WHERE created_at >= DATE_SUB(NOW(), INTERVAL 6 MONTH)
      GROUP BY YEAR(created_at), MONTH(created_at)
      ORDER BY year, month
    `);

    const activityData = activityRows.map((row) => ({
      mois: new Date(2000, row.month - 1, 1).toLocaleString('fr-FR', { month: 'short' }),
      transactions: parseInt(row.count, 10),
      revenue: parseFloat(row.amount),
    }));

    // ── Produits ─────────────────────────────────────────────────────────
    let products = { total: 0, pending: 0, approved: 0, rejected: 0 };
    try {
      const [[pr]] = await pool.query(`
        SELECT
          COUNT(*)                                 AS total,
          SUM(moderation_status = 'pending')       AS pending,
          SUM(moderation_status = 'approved')      AS approved,
          SUM(moderation_status = 'rejected')      AS rejected
        FROM products WHERE etat = 'disponible'
      `);
      products = {
        total:    parseInt(pr.total    || 0),
        pending:  parseInt(pr.pending  || 0),
        approved: parseInt(pr.approved || 0),
        rejected: parseInt(pr.rejected || 0),
      };
    } catch {}

    // ── Demandes de contact ───────────────────────────────────────────────
    let contactStats = { pending: 0, responded: 0, expired: 0, refunded: 0 };
    try {
      const [[cr]] = await pool.query(`
        SELECT
          SUM(status = 'pending')   AS pending,
          SUM(status = 'responded') AS responded,
          SUM(status = 'expired')   AS expired,
          SUM(status = 'refunded')  AS refunded
        FROM contact_requests`);
      contactStats = {
        pending:   parseInt(cr.pending   || 0),
        responded: parseInt(cr.responded || 0),
        expired:   parseInt(cr.expired   || 0),
        refunded:  parseInt(cr.refunded  || 0),
      };
    } catch {}

    // ── Paiements produits ────────────────────────────────────────────────
    let productPayments = { count: 0, revenue: 0 };
    try {
      const [[pp]] = await pool.query(
        `SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS revenue FROM product_payments WHERE status = 'paid'`
      );
      productPayments = { count: parseInt(pp.count || 0), revenue: parseFloat(pp.revenue || 0) };
    } catch {}

    // ── Agriculteurs suspendus ────────────────────────────────────────────
    let suspendedFarmers = 0;
    try {
      const [[sus]] = await pool.query(`SELECT COUNT(*) AS count FROM users WHERE suspended = 1`);
      suspendedFarmers = parseInt(sus.count || 0);
    } catch {}

    // ── Calcul growth revenus (mois en cours vs mois précédent) ──────────
    const revMonth     = parseFloat(txStats.revenue_month      || 0);
    const revLastMonth = parseFloat(txStats.revenue_last_month || 0);
    const revenueGrowth = revLastMonth > 0
      ? Math.round(((revMonth - revLastMonth) / revLastMonth) * 100)
      : (revMonth > 0 ? 100 : 0);

    const result = {
      users: {
        total:            parseInt(stats.total_users,       10),
        farmers:          parseInt(stats.total_farmers,     10),
        consumers:        parseInt(stats.total_consumers,   10),
        newThisMonth:     parseInt(stats.new_users_month,   10),
        newFarmersMonth:  parseInt(stats.new_farmers_month, 10),
        newConsumersMonth:parseInt(stats.new_consumers_month, 10),
      },
      revenue: {
        total:       parseFloat(txStats.total_revenue),
        thisMonth:   revMonth,
        lastMonth:   revLastMonth,
        growth:      revenueGrowth,
      },
      subscriptions: [
        { formule: 'BLEU',     count: parseInt(stats.active_subscriptions_bleu,     10) },
        { formule: 'GOLD',     count: parseInt(stats.active_subscriptions_gold,     10) },
        { formule: 'PLATINUM', count: parseInt(stats.active_subscriptions_platinum, 10) },
      ],
      transactions: {
        total:      parseInt(txStats.tx_total, 10),
        completed:  txCompleted,
        pending:    parseInt(txStats.tx_pending, 10),
        failed:     parseInt(txStats.tx_failed, 10),
        thisMonth:  parseInt(txStats.tx_month, 10),
      },
      products,
      activityData,
      contactRequests: contactStats,
      productPayments,
      suspendedFarmers,
    };

    dashCache.data = result;
    dashCache.expiresAt = Date.now() + DASH_CACHE_TTL;
    res.json(result);
  } catch (error) {
    console.error('Dashboard stats error:', error);
    res.status(500).json({
      code: 'ADMIN_DASHBOARD_ERROR',
      message: 'Échec de récupération des statistiques',
      details: process.env.NODE_ENV === 'development' ? error.message : null,
    });
  }
};

const getUsers = async (req, res) => {
  try {
    const { page = 1, limit = 10, role, search } = req.query;

    const users = await mysqlUserRepository.listUsers(
      { role, search },
      { page: parseInt(page, 10), limit: parseInt(limit, 10), role, search }
    );
    const total = await mysqlUserRepository.countUsers({ role, search });

    res.json({
      data: users.map(sanitizeUser),
      pagination: {
        currentPage: parseInt(page, 10),
        totalPages: Math.ceil(total / limit),
        totalItems: total,
      },
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ code: 'USER_FETCH_ERROR', message: 'Échec de récupération des utilisateurs' });
  }
};

const getUserById = async (req, res) => {
  try {
    const user = await mysqlUserRepository.findUserById(req.params.id);
    if (!user) {
      return res.status(404).json({ code: 'USER_NOT_FOUND', message: 'Utilisateur non trouvé' });
    }
    res.json(sanitizeUser(user));
  } catch (error) {
    res.status(500).json({ code: 'USER_FETCH_ERROR', message: "Échec de récupération de l'utilisateur" });
  }
};

const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    delete updates.motDePasse;
    delete updates.mot_de_passe;
    delete updates.role;

    const pool = getMysqlPool();

    const allowedFields = {
      nom: 'nom',
      email: 'email',
      contact: 'contact',
      fermeNom: 'ferme_nom',
      localisation: 'localisation',
      typeExploitation: 'type_exploitation',
      surface: 'surface',
      description: 'description',
      estActif: 'est_actif',
      isVerified: 'is_verified',
    };

    const setClauses = [];
    const values = [];

    Object.entries(updates).forEach(([key, value]) => {
      if (Object.prototype.hasOwnProperty.call(allowedFields, key)) {
        setClauses.push(`${allowedFields[key]} = ?`);
        values.push(value);
      }
    });

    if (setClauses.length === 0) {
      return res.status(400).json({ message: 'Aucun champ à mettre à jour' });
    }

    values.push(id);
    const [result] = await pool.query(
      `UPDATE users SET ${setClauses.join(', ')}, updated_at = NOW() WHERE id = ?`,
      values
    );

    if (!result.affectedRows) {
      return res.status(404).json({ code: 'USER_NOT_FOUND', message: 'Utilisateur non trouvé' });
    }

    const user = await mysqlUserRepository.findUserById(id);
    res.json(sanitizeUser(user));
  } catch (error) {
    // Numéro ou e-mail déjà pris par un autre compte → 409 explicite
    const { status, message } = profileUpdateError(error, "Échec de mise à jour de l'utilisateur");
    if (status === 500) console.error('Update user error:', error);
    res.status(status).json({ code: status === 409 ? 'USER_DUPLICATE' : 'USER_UPDATE_ERROR', message });
  }
};

const resetUserPassword = async (req, res) => {
  try {
    const { id } = req.params;
    const { nouveauMotDePasse } = req.body;

    if (!nouveauMotDePasse || nouveauMotDePasse.length < 6) {
      return res.status(400).json({ message: 'Le mot de passe doit contenir au moins 6 caractères' });
    }

    const user = await mysqlUserRepository.findUserById(id);
    if (!user) {
      return res.status(404).json({ code: 'USER_NOT_FOUND', message: 'Utilisateur non trouvé' });
    }

    const hashed = await bcrypt.hash(nouveauMotDePasse, 12);
    await mysqlUserRepository.updateUserPassword(id, hashed);

    await auditLog.logAction({
      adminId: req.user.id, adminNom: req.user.nom,
      action: 'user.reset_password', targetType: 'user', targetId: id,
      targetLabel: user.nom, details: { email: user.email },
    });

    return res.json({ success: true, message: 'Mot de passe réinitialisé avec succès.' });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ message: 'Erreur lors de la réinitialisation du mot de passe' });
  }
};

const updateUserRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!['agriculteur', 'consommateur', 'admin'].includes(role)) {
      return res.status(400).json({ code: 'INVALID_ROLE', message: 'Rôle invalide' });
    }

    const pool = getMysqlPool();
    const [result] = await pool.query(
      'UPDATE users SET role = ?, updated_at = NOW() WHERE id = ?',
      [role, id]
    );

    if (!result.affectedRows) {
      return res.status(404).json({ code: 'USER_NOT_FOUND', message: 'Utilisateur non trouvé' });
    }

    const user = await mysqlUserRepository.findUserById(id);
    auditLog.logAction({
      adminId: req.user.id, adminNom: req.user.nom,
      action: 'user.role_change', targetType: 'user', targetId: id,
      targetLabel: user?.nom, details: { newRole: role },
    });
    res.json(sanitizeUser(user));
  } catch (error) {
    console.error('Update role error:', error);
    res.status(500).json({ code: 'ROLE_UPDATE_ERROR', message: 'Échec de mise à jour du rôle' });
  }
};

const deleteUser = async (req, res) => {
  try {
    const target = await mysqlUserRepository.findUserById(req.params.id);
    const deleted = await mysqlUserRepository.deleteUser(req.params.id);
    if (!deleted) {
      return res.status(404).json({ code: 'USER_NOT_FOUND', message: 'Utilisateur non trouvé' });
    }
    auditLog.logAction({
      adminId: req.user.id, adminNom: req.user.nom,
      action: 'user.delete', targetType: 'user', targetId: req.params.id,
      targetLabel: target?.nom, details: { email: target?.email },
    });
    res.json({ message: 'Utilisateur supprimé avec succès' });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ code: 'USER_DELETE_ERROR', message: "Échec de suppression de l'utilisateur" });
  }
};

const getUserActivity = async (req, res) => {
  try {
    const { id } = req.params;
    const transactions = await mysqlTransactionRepository.getUserTransactions(id);
    const abonnements = await mysqlAbonnementRepository.getUserAbonnements(id);

    res.json({
      transactions: transactions.transactions,
      abonnements,
    });
  } catch (error) {
    res.status(500).json({ code: 'USER_ACTIVITY_ERROR', message: "Échec de récupération des activités" });
  }
};

// La table `transactions` n'est écrite par aucun flux de paiement réel (CinetPay v1
// écrit dans product_payments, pending_registrations, product_sponsor_payments —
// jamais dans `transactions`). On reconstitue donc l'historique réel par UNION sur
// ces trois tables plutôt que d'interroger une table structurellement vide.
// Chacune est créée à la volée au premier paiement de son type — pas garanties
// présentes (ex: installation neuve, ou aucun abonnement jamais vendu) — donc on
// ne les inclut dans l'UNION que si elles existent réellement, sous peine de
// faire planter toute la page transactions pour une table simplement pas encore créée.
const TRANSACTION_SOURCES = [
  {
    table: 'product_payments',
    sql: `SELECT
      pp.transaction_id AS reference, pp.amount AS montant, 'XOF' AS devise, 'cinetpay' AS methode,
      CASE pp.status WHEN 'paid' THEN 'completed' ELSE pp.status END AS statut,
      CONCAT('Déblocage contact — ', COALESCE(pr.nom, 'denrée supprimée')) AS description,
      pp.created_at AS created_at,
      COALESCE(pp.buyer_phone, 'Visiteur') AS user_nom, COALESCE(pp.buyer_email, '—') AS user_email
    FROM product_payments pp LEFT JOIN products pr ON pr.id = pp.product_id`,
  },
  {
    table: 'pending_registrations',
    sql: `SELECT
      reg.transaction_id AS reference, reg.amount AS montant, 'XOF' AS devise, 'cinetpay' AS methode,
      reg.status AS statut,
      CONCAT('Abonnement ', COALESCE(reg.formule, '?'), ' (', COALESCE(reg.role, '?'), ')') AS description,
      reg.created_at AS created_at, reg.nom AS user_nom, reg.email AS user_email
    FROM pending_registrations reg`,
  },
  {
    table: 'product_sponsor_payments',
    sql: `SELECT
      sp.transaction_id AS reference, sp.amount AS montant, 'XOF' AS devise, 'cinetpay' AS methode,
      CASE sp.status WHEN 'active' THEN 'completed' WHEN 'expired' THEN 'completed' ELSE sp.status END AS statut,
      CONCAT('Sponsoring — ', COALESCE(pr2.nom, 'denrée supprimée')) AS description,
      sp.created_at AS created_at, u.nom AS user_nom, u.email AS user_email
    FROM product_sponsor_payments sp
    LEFT JOIN products pr2 ON pr2.id = sp.product_id
    LEFT JOIN users u ON u.id = sp.seller_id`,
  },
];

// Résultat vide et sans lignes mais avec les bonnes colonnes, si aucune des trois
// tables n'existe encore (installation toute neuve).
const EMPTY_TRANSACTIONS_SQL =
  `SELECT NULL AS reference, 0 AS montant, 'XOF' AS devise, 'cinetpay' AS methode,
   NULL AS statut, NULL AS description, NULL AS created_at, NULL AS user_nom, NULL AS user_email
   WHERE 1=0`;

const buildTransactionsUnionSql = async (pool) => {
  // Garantit que product_payments (colonnes buyer_phone/buyer_email incluses) existe
  // avant d'y référer en SQL brut — ces colonnes ne sont sinon ajoutées qu'au premier
  // vrai paiement initié depuis le dernier redémarrage.
  await mysqlPaymentRepository.ensureTable();
  const [rows] = await pool.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name IN (?)`,
    [TRANSACTION_SOURCES.map((s) => s.table)]
  );
  const existing = new Set(rows.map((r) => r.table_name || r.TABLE_NAME));
  const parts = TRANSACTION_SOURCES.filter((s) => existing.has(s.table)).map((s) => s.sql);
  return parts.length ? parts.join(' UNION ALL ') : EMPTY_TRANSACTIONS_SQL;
};

const getTransactionStats = async (req, res) => {
  try {
    const pool = getMysqlPool();
    const unionSql = await buildTransactionsUnionSql(pool);
    const [[stats]] = await pool.query(`
      SELECT
        COUNT(*)                                                            AS total,
        COALESCE(SUM(CASE WHEN statut='completed' THEN montant ELSE 0 END), 0) AS revenue,
        COUNT(CASE WHEN statut='pending'  THEN 1 END)                       AS pending_count,
        COALESCE(SUM(CASE WHEN statut='pending' THEN montant ELSE 0 END), 0)  AS pending_amount,
        COUNT(CASE WHEN statut='failed'   THEN 1 END)                       AS failed_count,
        COUNT(CASE WHEN statut='completed' THEN 1 END)                      AS success_count
      FROM (${unionSql}) AS all_tx
    `);
    res.json({
      total:          Number(stats.total),
      revenue:        Number(stats.revenue),
      pendingCount:   Number(stats.pending_count),
      pendingAmount:  Number(stats.pending_amount),
      failedCount:    Number(stats.failed_count),
      successCount:   Number(stats.success_count),
    });
  } catch (error) {
    console.error('Transaction stats error:', error);
    res.status(500).json({ message: 'Erreur stats transactions' });
  }
};

const getTransactions = async (req, res) => {
  try {
    const pool = getMysqlPool();
    const unionSql = await buildTransactionsUnionSql(pool);
    const { page = 1, limit = 20, status, search } = req.query;
    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const offset = (pageNum - 1) * limitNum;

    const conditions = [];
    const values = [];
    if (status && status !== 'all') {
      if (status === 'success') conditions.push(`statut = 'completed'`);
      else { conditions.push('statut = ?'); values.push(status); }
    }
    if (search?.trim()) {
      conditions.push('(reference LIKE ? OR user_nom LIKE ? OR user_email LIKE ?)');
      const like = `%${search.trim()}%`;
      values.push(like, like, like);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const [countResult, transactionsResult] = await Promise.all([
      pool.query(`SELECT COUNT(*) AS total FROM (${unionSql}) AS all_tx ${where}`, values),
      pool.query(
        `SELECT * FROM (${unionSql}) AS all_tx
         ${where}
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`,
        [...values, limitNum, offset]
      ),
    ]);
    const rows = transactionsResult[0];
    const total = parseInt(countResult[0][0].total, 10);
    const transactions = rows.map((r, i) => ({
      id: `${r.reference}-${i}`,
      reference: r.reference,
      montant: Number(r.montant),
      devise: r.devise || 'XOF',
      methode: r.methode || '—',
      statut: r.statut,
      description: r.description || '',
      createdAt: r.created_at,
      userNom: r.user_nom || 'Visiteur',
      userEmail: r.user_email || '—',
    }));

    res.json({
      data: transactions,
      pagination: { currentPage: pageNum, totalPages: Math.ceil(total / limitNum), totalItems: total },
    });
  } catch (error) {
    console.error('Get transactions error:', error);
    res.status(500).json({ code: 'TRANSACTION_FETCH_ERROR', message: 'Échec de récupération des transactions' });
  }
};

// Les abonnements payants ne concernent plus que les agriculteurs (les consommateurs
// sont passés au paiement à l'unité, cf. productPayments.js) — la table `abonnements`
// n'est écrite par aucun flux réel depuis le passage du webhook CinetPay à
// `user_subscriptions` (voir cinetpayNotify.js), qui est la seule source vraie ici,
// filtrée à role = 'agriculteur' comme filet de sécurité.
const getSubscriptions = async (req, res) => {
  try {
    const pool = getMysqlPool();
    const { status, formule, page = 1, limit = 20, search } = req.query;
    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const offset = (pageNum - 1) * limitNum;

    const conditions = ["u.role = 'agriculteur'"];
    const values = [];
    if (status === 'active')         { conditions.push("us.date_fin >= NOW() AND us.statut = 'actif'"); }
    else if (status === 'expired')   { conditions.push('us.date_fin < NOW()'); }
    else if (status === 'cancelled') { conditions.push("us.statut = 'suspendu'"); }
    else if (status === 'pending')   { conditions.push("us.statut = 'en_attente'"); }
    else if (status === 'expiring_soon') {
      conditions.push("us.date_fin >= NOW() AND us.date_fin <= DATE_ADD(NOW(), INTERVAL 7 DAY) AND us.statut = 'actif'");
    }
    if (formule) { conditions.push('us.formule = ?'); values.push(formule); }
    if (search?.trim()) {
      conditions.push('(u.nom LIKE ? OR u.email LIKE ?)');
      const like = `%${search.trim()}%`;
      values.push(like, like);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;

    const [[statsRow], [countRow], [rows]] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)                                                                            AS total,
          SUM(us.date_fin >= NOW() AND us.statut = 'actif')                                    AS active,
          SUM(us.date_fin < NOW())                                                              AS expired,
          SUM(us.statut = 'suspendu')                                                           AS cancelled,
          SUM(us.statut = 'en_attente')                                                         AS pending,
          SUM(us.date_fin >= NOW() AND us.date_fin <= DATE_ADD(NOW(), INTERVAL 7 DAY) AND us.statut = 'actif') AS expiring_soon,
          COALESCE(SUM(us.montant), 0)                                                          AS total_revenue,
          SUM(us.formule = 'BLEU')                                                              AS bleu,
          SUM(us.formule = 'GOLD')                                                              AS gold,
          SUM(us.formule = 'PLATINUM')                                                          AS platinum
        FROM user_subscriptions us
        JOIN users u ON u.id = us.user_id
        WHERE u.role = 'agriculteur'`),
      pool.query(
        `SELECT COUNT(*) AS total FROM user_subscriptions us JOIN users u ON u.id = us.user_id ${where}`,
        values
      ),
      pool.query(
        `SELECT us.*, u.nom AS user_nom, u.email AS user_email
         FROM user_subscriptions us
         JOIN users u ON u.id = us.user_id
         ${where}
         ORDER BY us.date_debut DESC LIMIT ? OFFSET ?`,
        [...values, limitNum, offset]
      ),
    ]);

    const subscriptions = rows.map(r => ({
      id: r.id,
      formule: r.formule,
      montant: Number(r.montant),
      dateDebut: r.date_debut,
      dateExpiration: r.date_fin,
      status: r.statut === 'suspendu' ? 'cancelled' : r.statut === 'en_attente' ? 'pending' : undefined,
      isActive: r.statut === 'actif' && new Date(r.date_fin) >= new Date(),
      createdAt: r.created_at,
      userNom: r.user_nom || 'Inconnu',
      userEmail: r.user_email || '—',
    }));

    res.json({
      data: subscriptions,
      stats: {
        total:        parseInt(statsRow[0].total         || 0),
        active:       parseInt(statsRow[0].active        || 0),
        expired:      parseInt(statsRow[0].expired       || 0),
        cancelled:    parseInt(statsRow[0].cancelled     || 0),
        pending:      parseInt(statsRow[0].pending       || 0),
        expiringSoon: parseInt(statsRow[0].expiring_soon || 0),
        totalRevenue: parseFloat(statsRow[0].total_revenue || 0),
        byFormule: {
          BLEU:     parseInt(statsRow[0].bleu     || 0),
          GOLD:     parseInt(statsRow[0].gold     || 0),
          PLATINUM: parseInt(statsRow[0].platinum || 0),
        },
      },
      pagination: {
        currentPage: pageNum,
        totalPages: Math.ceil(parseInt(countRow[0].total, 10) / limitNum),
        totalItems: parseInt(countRow[0].total, 10),
      },
    });
  } catch (error) {
    console.error('Get subscriptions error:', error);
    res.status(500).json({ code: 'SUBSCRIPTION_FETCH_ERROR', message: 'Échec de récupération des abonnements' });
  }
};

const createAdminUser = async (req, res) => {
  try {
    const { nom, email, motDePasse, contact, role, fermeNom, localisation } = req.body;

    const [existingEmail, existingContact] = await Promise.all([
      mysqlUserRepository.findUserByEmail(email),
      mysqlUserRepository.findUserByContact(contact),
    ]);
    if (existingEmail) return res.status(409).json({ message: 'Cet email est déjà utilisé' });
    if (existingContact) return res.status(409).json({ message: 'Ce contact est déjà utilisé' });

    const hashed = await bcrypt.hash(motDePasse, 10);
    await mysqlUserRepository.createUser({
      nom,
      email,
      motDePasse: hashed,
      contact,
      role: role || 'consommateur',
      fermeNom: role === 'agriculteur' ? fermeNom : null,
      localisation: role === 'agriculteur' ? localisation : null,
      isVerified: true,
    });

    const user = await mysqlUserRepository.findUserByEmail(email);
    auditLog.logAction({
      adminId: req.user.id, adminNom: req.user.nom,
      action: 'user.create', targetType: 'user', targetId: user?.id,
      targetLabel: nom, details: { email, role: role || 'consommateur' },
    });
    res.status(201).json({ success: true, data: sanitizeUser(user) });
  } catch (error) {
    console.error('Create admin user error:', error);
    res.status(500).json({ message: "Échec de création de l'utilisateur" });
  }
};

const suspendUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { suspended } = req.body;
    const pool = getMysqlPool();

    await pool.query(
      'UPDATE users SET suspended = ?, suspended_at = ?, updated_at = NOW() WHERE id = ?',
      [suspended ? 1 : 0, suspended ? new Date() : null, id]
    );

    const user = await mysqlUserRepository.findUserById(id);
    if (!user) return res.status(404).json({ message: 'Utilisateur non trouvé' });

    auditLog.logAction({
      adminId: req.user.id, adminNom: req.user.nom,
      action: suspended ? 'user.suspend' : 'user.unsuspend',
      targetType: 'user', targetId: id, targetLabel: user.nom,
    });
    res.json({ success: true, data: sanitizeUser(user) });
  } catch (error) {
    console.error('Suspend user error:', error);
    res.status(500).json({ message: 'Échec de suspension' });
  }
};

const getSystemStatus = async (req, res) => {
  const pool = getMysqlPool();

  // MySQL ping
  let mysqlStatus = 'ok';
  let dbCounts = {};
  try {
    const [[counts]] = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM users)        AS users,
        (SELECT COUNT(*) FROM transactions) AS transactions,
        (SELECT COUNT(*) FROM abonnements)  AS abonnements,
        (SELECT COUNT(*) FROM products)     AS products
    `);
    dbCounts = counts;
  } catch {
    mysqlStatus = 'error';
  }

  // Email ping (verify transport)
  let emailStatus = 'unknown';
  let emailConfig = {};
  try {
    const nodemailer = require('nodemailer');
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await transport.verify();
    emailStatus = 'ok';
    emailConfig = {
      host: process.env.SMTP_HOST || '—',
      from: process.env.EMAIL_FROM || '—',
      user: process.env.SMTP_USER ? process.env.SMTP_USER.slice(0, 4) + '****' : '—',
    };
  } catch {
    emailStatus = 'error';
    emailConfig = {
      host: process.env.SMTP_HOST || '—',
      from: process.env.EMAIL_FROM || '—',
      user: process.env.SMTP_USER ? process.env.SMTP_USER.slice(0, 4) + '****' : '—',
    };
  }

  const sslInfo = await checkSslCertificate();

  const memMB = (bytes) => Math.round(bytes / 1024 / 1024);
  const mem = process.memoryUsage();

  res.json({
    mysql: { status: mysqlStatus, counts: dbCounts },
    ssl: sslInfo,
    whatsapp: {
      status: isWhatsAppReady() ? 'ok' : 'disconnected',
      enabled: process.env.WHATSAPP_ENABLED !== 'false',
    },
    email: { status: emailStatus, config: emailConfig },
    server: {
      nodeVersion: process.version,
      uptimeSeconds: Math.round(process.uptime()),
      env: process.env.NODE_ENV || 'development',
      memory: { rss: memMB(mem.rss), heapUsed: memMB(mem.heapUsed), heapTotal: memMB(mem.heapTotal) },
    },
  });
};

const sendTestNotification = async (req, res) => {
  const admin = req.user;
  // Priorité : adresse(s) configurée(s) en base (plusieurs possibles), sinon email du compte connecté
  let recipients = admin.email ? [admin.email] : [];
  try {
    const { get } = require('../repositories/mysqlAppSettingsRepository');
    const configured = parseEmailList(await get('admin_email')).valid;
    if (configured.length) recipients = configured;
  } catch { /* ignore si DB pas prête */ }
  if (!recipients.length) return res.status(400).json({ message: 'Email admin introuvable' });
  const to = recipients.join(', ');

  try {
    await sendGeneric(
      to,
      'Test de notification — VivriMarket Admin',
      `<p>Bonjour <strong>${admin.nom || 'Admin'}</strong>,</p>
       <p>Ceci est un email de test envoyé depuis le panneau d'administration de VivriMarket.</p>
       <p>Si vous recevez cet email, la configuration SMTP est correcte.</p>
       <p style="color:#64748b;font-size:0.85em">Envoyé le ${new Date().toLocaleString('fr-FR')}</p>`
    );
    res.json({ success: true, message: `Email de test envoyé à ${to}` });
  } catch (err) {
    res.status(500).json({ success: false, message: `Échec envoi : ${err.message}` });
  }
};

const getAuditLogs = async (req, res) => {
  try {
    const { page = 1, limit = 20, action, adminId } = req.query;
    const result = await auditLog.getLogs({
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      action,
      adminId,
    });
    res.json(result);
  } catch (error) {
    console.error('Audit logs error:', error);
    res.status(500).json({ message: 'Erreur récupération audit logs' });
  }
};

module.exports = {
  sanitizeUser,
  getDashboardStats,
  getUsers,
  getUserById,
  updateUser,
  resetUserPassword,
  updateUserRole,
  deleteUser,
  getUserActivity,
  getTransactionStats,
  getTransactions,
  getSubscriptions,
  createAdminUser,
  suspendUser,
  getAuditLogs,
  getSystemStatus,
  sendTestNotification,
};
