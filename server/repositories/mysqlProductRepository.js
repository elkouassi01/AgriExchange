const { randomUUID } = require('crypto');
const { getMysqlPool } = require('../config/mysql');

const SORTABLE_COLUMNS = {
  createdAt: 'p.created_at',
  prix: 'p.prix',
  nom: 'p.nom',
  stock: 'p.stock',
  dateRecolte: 'p.date_recolte',
};

const parseJson = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return []; }
  }
  return [];
};

const normalizeProductRow = (row) => {
  if (!row) return null;
  return {
    id: row.id,
    _id: row.id,
    nom: row.nom,
    prix: Number(row.prix),
    description: row.description || '',
    imageUrl: row.image_url,
    images: parseJson(row.images),
    categorie: row.categorie,
    stock: row.stock,
    unite: row.unite,
    sellerId: row.seller_id,
    dateRecolte: row.date_recolte,
    mensurations: row.mensurations || '',
    etat: row.etat,
    tags: parseJson(row.tags),
    certifications: parseJson(row.certifications),
    isFeatured: Boolean(row.is_featured),
    viewsCount: Number(row.views_count || 0),
    // Vues gagnées depuis l'activation du sponsoring payant en cours — null si pas
    // de sponsoring payant actif (le badge "vues gagnées" ne s'affiche pas côté client).
    sponsorViewsGained:
      row.paid_sponsor_until && new Date(row.paid_sponsor_until) > new Date() && row.sponsor_views_at_start != null
        ? Math.max(0, Number(row.views_count || 0) - Number(row.sponsor_views_at_start))
        : null,
    rating: Number(row.rating || 0),
    reviewsCount: row.reviews_count || 0,
    moderationStatus: row.moderation_status || 'approved',
    moderationNote: row.moderation_note || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    vendeur: row.seller_id
      ? {
          id: row.seller_id,
          _id: row.seller_id,
          nom: row.seller_nom,
          email: row.seller_email,
          contact: row.seller_contact,
          fermeNom: row.seller_ferme_nom,
          rating: 0,
          adresse: row.seller_localisation,
          description: row.seller_type_exploitation,
        }
      : null,
  };
};

const parseArrayParam = (value) => {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return value.split(',').map((item) => item.trim()).filter(Boolean);
    }
  }
  return [];
};

const baseSelect = `
  SELECT
    p.*,
    (
      SELECT JSON_ARRAYAGG(url)
      FROM product_images
      WHERE product_id = p.id
    ) AS images,
    (
      SELECT views_at_start FROM product_sponsor_payments psp
      WHERE psp.product_id = p.id AND psp.status = 'active'
      ORDER BY psp.end_date DESC LIMIT 1
    ) AS sponsor_views_at_start,
    u.nom           AS seller_nom,
    u.email         AS seller_email,
    u.contact       AS seller_contact,
    u.ferme_nom     AS seller_ferme_nom,
    u.localisation  AS seller_localisation,
    u.type_exploitation AS seller_type_exploitation
  FROM products p
  JOIN users u ON u.id = p.seller_id AND (u.suspended IS NULL OR u.suspended = 0)
`;

const buildFilters = (params, values, options = {}) => {
  const clauses = [];

  if (options.onlyInStock) {
    clauses.push('p.stock > 0');
  }

  if (options.onlyApproved) {
    clauses.push("p.moderation_status = 'approved'");
  }

  if (params.moderationStatus) {
    clauses.push('p.moderation_status = ?');
    values.push(params.moderationStatus);
  }

  if (params.categorie) {
    values.push(String(params.categorie).toLowerCase());
    clauses.push('LOWER(p.categorie) = ?');
  }

  if (params.etat) {
    values.push(String(params.etat).toLowerCase());
    clauses.push('LOWER(p.etat) = ?');
  }

  if (params.minPrix) {
    values.push(Number(params.minPrix));
    clauses.push('p.prix >= ?');
  }

  if (params.maxPrix) {
    values.push(Number(params.maxPrix));
    clauses.push('p.prix <= ?');
  }

  if (params.search && String(params.search).trim()) {
    const term = `%${String(params.search).trim().toLowerCase()}%`;
    values.push(term, term, term);
    clauses.push('(LOWER(p.nom) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(CAST(p.tags AS CHAR)) LIKE ?)');
  }

  if (params.sellerId) {
    values.push(params.sellerId);
    clauses.push('p.seller_id = ?');
  }

  return clauses;
};

const listProducts = async (params = {}, options = {}) => {
  const pool = getMysqlPool();
  const values = [];
  const whereClauses = buildFilters(params, values, options);
  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const page = Math.max(parseInt(params.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(params.limit, 10) || 10, 1), 50);
  const offset = (page - 1) * limit;

  const sortColumn = SORTABLE_COLUMNS[params.sortBy] || SORTABLE_COLUMNS.createdAt;
  const sortDirection = params.sortOrder === 'asc' ? 'ASC' : 'DESC';

  // Les denrées sponsorisées (gratuites via is_featured ou payantes via
  // paid_sponsor_until non expiré) passent en tête de liste, avant le tri demandé.
  const sponsorRank = "(p.is_featured = 1 OR (p.paid_sponsor_until IS NOT NULL AND p.paid_sponsor_until > NOW())) DESC";

  const countQuery = `SELECT COUNT(*) AS total FROM products p ${whereSql}`;
  const listQuery = `
    ${baseSelect}
    ${whereSql}
    ORDER BY ${sponsorRank}, ${sortColumn} ${sortDirection}
    LIMIT ? OFFSET ?
  `;

  const [[countRows], [listRows]] = await Promise.all([
    pool.query(countQuery, values),
    pool.query(listQuery, [...values, limit, offset]),
  ]);

  const total = parseInt(countRows[0]?.total || 0, 10);
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

  return {
    docs: listRows.map(normalizeProductRow),
    page,
    totalPages,
    totalDocs: total,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
    limit,
  };
};

const findProductById = async (id) => {
  const pool = getMysqlPool();
  const query = `${baseSelect} WHERE p.id = ? LIMIT 1`;
  const [rows] = await pool.query(query, [id]);
  return normalizeProductRow(rows[0]);
};

// Incrémente le compteur de vues d'une denrée — utilisé pour calculer les vues
// gagnées grâce au sponsoring payant (voir sponsorViewsGained). Best-effort : ne
// doit jamais faire échouer l'affichage de la fiche produit.
const incrementViewCount = async (id) => {
  const pool = getMysqlPool();
  try {
    await pool.query('UPDATE products SET views_count = views_count + 1 WHERE id = ?', [id]);
  } catch (err) {
    console.error('[incrementViewCount]', err.message);
  }
};

const createProduct = async (payload) => {
  const pool = getMysqlPool();
  const conn = await pool.getConnection();
  const productId = randomUUID();

  try {
    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO products (
        id, seller_id, nom, prix, description, image_url, categorie, stock, unite,
        date_recolte, mensurations, etat, tags, certifications
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        productId,
        payload.sellerId,
        payload.nom,
        payload.prix,
        payload.description || '',
        payload.imageUrl || null,
        payload.categorie,
        payload.stock,
        payload.unite,
        payload.dateRecolte,
        payload.mensurations || '',
        payload.etat,
        JSON.stringify(payload.tags || []),
        JSON.stringify(payload.certifications || []),
      ]
    );

    const images = parseArrayParam(payload.images);
    for (const image of images) {
      await conn.query(
        'INSERT INTO product_images (id, product_id, url) VALUES (?, ?, ?)',
        [randomUUID(), productId, image]
      );
    }

    await conn.commit();
    return findProductById(productId);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

const updateProduct = async (id, sellerId, updates) => {
  const pool = getMysqlPool();
  const conn = await pool.getConnection();

  const allowedColumns = {
    nom: 'nom',
    prix: 'prix',
    description: 'description',
    categorie: 'categorie',
    stock: 'stock',
    unite: 'unite',
    dateRecolte: 'date_recolte',
    mensurations: 'mensurations',
    etat: 'etat',
    tags: 'tags',
    certifications: 'certifications',
    imageUrl: 'image_url',
  };

  try {
    await conn.beginTransaction();

    const setClauses = [];
    const values = [];

    Object.entries(updates).forEach(([key, value]) => {
      if (!Object.prototype.hasOwnProperty.call(allowedColumns, key)) return;
      const dbValue = (key === 'tags' || key === 'certifications')
        ? JSON.stringify(Array.isArray(value) ? value : [])
        : value;
      values.push(dbValue);
      setClauses.push(`${allowedColumns[key]} = ?`);
    });

    if (setClauses.length) {
      values.push(id, sellerId);
      const [result] = await conn.query(
        `UPDATE products SET ${setClauses.join(', ')}, updated_at = NOW()
         WHERE id = ? AND seller_id = ?`,
        values
      );
      if (!result.affectedRows) {
        await conn.rollback();
        return null;
      }
    } else {
      const [existing] = await conn.query(
        'SELECT id FROM products WHERE id = ? AND seller_id = ? LIMIT 1',
        [id, sellerId]
      );
      if (!existing.length) {
        await conn.rollback();
        return null;
      }
    }

    if (Object.prototype.hasOwnProperty.call(updates, 'images')) {
      await conn.query('DELETE FROM product_images WHERE product_id = ?', [id]);
      const images = parseArrayParam(updates.images);
      for (const image of images) {
        await conn.query(
          'INSERT INTO product_images (id, product_id, url) VALUES (?, ?, ?)',
          [randomUUID(), id, image]
        );
      }
    }

    await conn.commit();
    return findProductById(id);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

const deleteProduct = async (id, sellerId) => {
  const pool = getMysqlPool();
  const [result] = await pool.query(
    'DELETE FROM products WHERE id = ? AND seller_id = ?',
    [id, sellerId]
  );
  return result.affectedRows > 0;
};

const isProductOwnedBy = async (productId, sellerId) => {
  if (!productId || !sellerId) return false;
  const pool = getMysqlPool();
  const [rows] = await pool.query('SELECT 1 FROM products WHERE id = ? AND seller_id = ? LIMIT 1', [productId, sellerId]);
  return rows.length > 0;
};

const addProductImages = async (productId, urls) => {
  const pool = getMysqlPool();
  for (const url of urls) {
    await pool.query(
      'INSERT INTO product_images (id, product_id, url) VALUES (?, ?, ?)',
      [randomUUID(), productId, url]
    );
  }
};

const deleteProductImage = async (productId, imageId, sellerId) => {
  const pool = getMysqlPool();
  // Vérifie que le produit appartient au vendeur avant de supprimer
  const [product] = await pool.query(
    'SELECT id FROM products WHERE id = ? AND seller_id = ?',
    [productId, sellerId]
  );
  if (!product.length) return false;
  const [result] = await pool.query(
    'DELETE FROM product_images WHERE id = ? AND product_id = ?',
    [imageId, productId]
  );
  return result.affectedRows > 0;
};

const getSponsoredProducts = async (limit = 8) => {
  const pool = getMysqlPool();
  // Inclure : sponsorisation gratuite (is_featured=1) OU payante non expirée
  // Note: paid_sponsor_until may not exist yet on older DBs - handled gracefully
  try {
    const [rows] = await pool.query(
      `${baseSelect}
       WHERE (
         p.is_featured = 1
         OR (p.paid_sponsor_until IS NOT NULL AND p.paid_sponsor_until > NOW())
       )
       AND p.stock > 0
       AND COALESCE(p.moderation_status, 'approved') = 'approved'
       AND (u.suspended IS NULL OR u.suspended = 0)
       ORDER BY p.is_featured DESC, p.updated_at DESC
       LIMIT ?`,
      [limit],
    );
    return rows.map((row) => ({
      ...normalizeProductRow(row),
      isPaidSponsor: row.paid_sponsor_until && new Date(row.paid_sponsor_until) > new Date(),
      paidSponsorUntil: row.paid_sponsor_until || null,
    }));
  } catch (err) {
    // Fallback si paid_sponsor_until n'existe pas
    const [rows] = await pool.query(
      `${baseSelect}
       WHERE p.is_featured = 1
       AND p.stock > 0
       AND COALESCE(p.moderation_status, 'approved') = 'approved'
       AND (u.suspended IS NULL OR u.suspended = 0)
       ORDER BY p.updated_at DESC
       LIMIT ?`,
      [limit],
    );
    return rows.map(normalizeProductRow);
  }
};

const getRecentApprovedProducts = async (limit = 8) => {
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `${baseSelect}
     WHERE p.stock > 0
       AND COALESCE(p.moderation_status, 'approved') = 'approved'
     ORDER BY p.created_at DESC
     LIMIT ?`,
    [limit],
  );
  return rows.map(normalizeProductRow);
};

const toggleSponsor = async (productId, sellerId, activate) => {
  const pool = getMysqlPool();
  const [result] = await pool.query(
    'UPDATE products SET is_featured = ? WHERE id = ? AND seller_id = ?',
    [activate ? 1 : 0, productId, sellerId],
  );
  return result.affectedRows > 0;
};

const countSponsoredBySeller = async (sellerId) => {
  const pool = getMysqlPool();
  const [[row]] = await pool.query(
    'SELECT COUNT(*) AS cnt FROM products WHERE seller_id = ? AND is_featured = 1',
    [sellerId],
  );
  return Number(row.cnt || 0);
};

const getSellerStats = async (sellerId) => {
  const pool = getMysqlPool();

  const [[prodStats]] = await pool.query(
    `SELECT
       COUNT(*)                                          AS total_products,
       SUM(CASE WHEN stock > 0  THEN 1 ELSE 0 END)      AS in_stock,
       SUM(CASE WHEN stock = 0  THEN 1 ELSE 0 END)      AS out_of_stock,
       ROUND(AVG(prix), 0)                              AS avg_price,
       MAX(created_at)                                  AS last_product_at
     FROM products WHERE seller_id = ?`,
    [sellerId],
  );

  const [[viewStats]] = await pool.query(
    `SELECT
       COUNT(*)                                                                              AS total_views,
       SUM(CASE WHEN pv.month_key = DATE_FORMAT(NOW(),'%Y-%m') THEN 1 ELSE 0 END)           AS views_this_month
     FROM product_views pv
     JOIN products p ON p.id = pv.product_id
     WHERE p.seller_id = ?`,
    [sellerId],
  );

  const [[msgStats]] = await pool.query(
    `SELECT COUNT(DISTINCT sender_id) AS unique_contacts
     FROM messages
     WHERE receiver_id = ?`,
    [sellerId],
  );

  const [[reviewStats]] = await pool.query(
    `SELECT ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count
     FROM seller_reviews WHERE seller_id = ?`,
    [sellerId],
  );

  const [[payStats]] = await pool.query(
    `SELECT COUNT(*) AS paid_count
     FROM product_payments pp
     JOIN products p ON p.id = pp.product_id
     WHERE p.seller_id = ? AND pp.status = 'paid'`,
    [sellerId],
  );

  const [categories] = await pool.query(
    `SELECT categorie, COUNT(*) AS count
     FROM products WHERE seller_id = ?
     GROUP BY categorie ORDER BY count DESC LIMIT 6`,
    [sellerId],
  );

  return {
    products: {
      total:       Number(prodStats.total_products || 0),
      inStock:     Number(prodStats.in_stock       || 0),
      outOfStock:  Number(prodStats.out_of_stock   || 0),
      avgPrice:    Number(prodStats.avg_price       || 0),
      lastProductAt: prodStats.last_product_at || null,
    },
    views: {
      total:     Number(viewStats.total_views    || 0),
      thisMonth: Number(viewStats.views_this_month || 0),
    },
    contacts: {
      uniqueBuyers: Number(msgStats.unique_contacts || 0),
    },
    reviews: {
      avgRating:   reviewStats.avg_rating !== null ? Number(reviewStats.avg_rating) : null,
      count:       Number(reviewStats.review_count || 0),
    },
    payments: {
      paidCount:        Number(payStats.paid_count || 0),
      estimatedRevenue: Number(payStats.paid_count || 0) * 150,
    },
    categories: categories.map((r) => ({ categorie: r.categorie, count: Number(r.count) })),
  };
};

module.exports = {
  createProduct,
  deleteProduct,
  findProductById,
  incrementViewCount,
  listProducts,
  parseArrayParam,
  updateProduct,
  isProductOwnedBy,
  addProductImages,
  deleteProductImage,
  getSellerStats,
  getSponsoredProducts,
  getRecentApprovedProducts,
  toggleSponsor,
  countSponsoredBySeller,
};
