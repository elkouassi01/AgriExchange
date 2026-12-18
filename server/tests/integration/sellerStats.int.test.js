// Statistiques du vendeur (tableau de bord agriculteur) contre une vraie base de TEST.
//   TEST_MYSQL_DATABASE=agriexchange_test MYSQL_HOST=… MYSQL_USER=… MYSQL_PASSWORD=… npm test
// Ignoré sans TEST_MYSQL_DATABASE. Ne jamais pointer vers la base de production.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('crypto');

const DB = process.env.TEST_MYSQL_DATABASE;
const skip = !DB && 'TEST_MYSQL_DATABASE non défini';

test('getSellerStats', { skip }, async (t) => {
  process.env.MYSQL_DATABASE = DB;
  const { getMysqlPool } = require('../../config/mysql');
  const { ensureColumns, ensureSellerReviewsTable } = require('../../utils/dbMigrations');
  const productRepo = require('../../repositories/mysqlProductRepository');
  const pool = getMysqlPool();
  await ensureColumns();
  await ensureSellerReviewsTable();

  const sellerId = randomUUID();
  const buyers = [randomUUID(), randomUUID()];
  const productId = randomUUID();
  t.after(async () => {
    await pool.query('DELETE FROM seller_reviews WHERE seller_id = ?', [sellerId]);
    await pool.query('DELETE FROM products WHERE id = ?', [productId]);
    await pool.query('DELETE FROM users WHERE id IN (?)', [[sellerId, ...buyers]]);
    await pool.end();
  });

  const stamp = String(Date.now()).slice(-8);
  const users = [[sellerId, 'agriculteur'], [buyers[0], 'consommateur'], [buyers[1], 'consommateur']];
  for (const [i, [id, role]] of users.entries()) {
    await pool.query(
      `INSERT INTO users (id, nom, email, mot_de_passe, contact, role, is_verified) VALUES (?, ?, ?, 'x', ?, ?, 1)`,
      [id, `Stats ${i}`, `stats${i}-${stamp}@test.invalid`, `+9997${i}${stamp}`, role]
    );
  }
  await pool.query(
    `INSERT INTO products (id, seller_id, nom, prix, categorie, date_recolte, stock) VALUES (?, ?, 'Igname', 1000, 'tubercules', CURDATE(), 5)`,
    [productId, sellerId]
  );
  await pool.query(
    `INSERT INTO seller_reviews (id, seller_id, buyer_id, rating, comment) VALUES (UUID(), ?, ?, 4, ''), (UUID(), ?, ?, 5, '')`,
    [sellerId, buyers[0], sellerId, buyers[1]]
  );

  const stats = await productRepo.getSellerStats(sellerId);
  assert.equal(stats.products.total, 1);
  assert.equal(stats.products.inStock, 1);
  assert.equal(stats.reviews.count, 2);
  assert.equal(stats.reviews.avgRating, 4.5);
  assert.deepEqual(stats.categories, [{ categorie: 'tubercules', count: 1 }]);
});
