// Tests d'intégration des dépôts SQL du contact payé.
// Ne tournent que contre une base de TEST déjà initialisée (npm run db:mysql:init) :
//   TEST_MYSQL_DATABASE=agriexchange_test MYSQL_HOST=… MYSQL_USER=… MYSQL_PASSWORD=… npm test
// Sans TEST_MYSQL_DATABASE, ils sont ignorés. Ne jamais pointer vers la base de production.
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('crypto');

const DB = process.env.TEST_MYSQL_DATABASE;
const skip = !DB && 'TEST_MYSQL_DATABASE non défini';

test('dépôts du contact payé', { skip }, async (t) => {
  process.env.MYSQL_DATABASE = DB;
  const { getMysqlPool } = require('../../config/mysql');
  const { ensureColumns, ensureContactRelaySchema } = require('../../utils/dbMigrations');
  const contactRepo = require('../../repositories/mysqlContactRequestRepository');
  const userRepo = require('../../repositories/mysqlUserRepository');
  const pool = getMysqlPool();
  // Même ordre qu'au démarrage du serveur (connectToMysql)
  await ensureColumns();
  await ensureContactRelaySchema();

  const tag = randomUUID().slice(0, 8);
  const created = [];
  t.after(async () => {
    if (created.length) {
      await pool.query('DELETE FROM contact_requests WHERE seller_id IN (?)', [created]);
      await pool.query('DELETE FROM users WHERE id IN (?)', [created]);
    }
    await pool.end();
  });
  const seller = await userRepo.createUser({ nom: 'Vendeur ' + tag, email: `v${tag}@test.invalid`, motDePasse: 'x', contact: `+225 07 ${String(Date.now()).slice(-8)}`, role: 'agriculteur' });
  created.push(seller.id);
  const buyer = await userRepo.createLightUser({ nom: 'Client ' + tag, contactDigits: '99' + Date.now(), passwordHash: 'x' });
  created.push(buyer.id);

  await t.test('insertIfAbsent : un seul contact par paiement', async () => {
    const data = { paymentId: 'PVTEST' + tag, productId: 'p1', productNom: 'Tomates', sellerId: seller.id, sellerPhone: seller.contact, buyerId: buyer.id, buyerPhone: buyer.contact, buyerEmail: null, amount: 150, delayHours: 72 };
    const first = await contactRepo.insertIfAbsent(data);
    const second = await contactRepo.insertIfAbsent(data);
    assert.equal(first.created, true);
    const [[gap]] = await pool.query('SELECT TIMESTAMPDIFF(MINUTE, created_at, expires_at) AS m FROM contact_requests WHERE id = ?', [first.id]);
    assert.equal(Number(gap.m), 72 * 60);
    assert.equal(second.created, false);
    assert.equal(second.id, first.id);
  });

  await t.test('findUserByNormalizedContact ignore le format', async () => {
    const found = await userRepo.findUserByNormalizedContact(seller.contact.replace(/\D/g, ''));
    assert.equal(found && found.id, seller.id);
  });

  await t.test('findUsersByNormalizedContact, listRecentOpenForUsers, markEstablished, hasSellerMessageSince', async () => {
    const all = await userRepo.findUsersByNormalizedContact(seller.contact.replace(/\D/g, ''));
    assert.deepEqual(all.map((u) => u.id), [seller.id]);
    const recent = await contactRepo.listRecentOpenForUsers([buyer.id], 30);
    assert.equal(recent.length, 1);
    assert.equal(recent[0].seller_id, seller.id);
    assert.equal(await contactRepo.hasSellerMessageSince(seller.id, buyer.id, new Date(Date.now() - 3600e3)), false);
    const linkRepo = require('../../repositories/mysqlRelayLinkRepository');
    await linkRepo.save('WATEST' + tag, recent[0].id, buyer.id);
    assert.equal((await linkRepo.find('WATEST' + tag)).recipient_user_id, buyer.id);
    await pool.query('DELETE FROM whatsapp_relay_links WHERE wa_message_id = ?', ['WATEST' + tag]);
  });

  await t.test('getStats, listToRefund, listSuspendedSellers s\'exécutent', async () => {
    const stats = await contactRepo.getStats();
    assert.ok(stats.pending >= 1);
    assert.ok(Array.isArray(await contactRepo.listToRefund()));
    assert.ok(Array.isArray(await contactRepo.listSuspendedSellers()));
  });

  await t.test('convertToLightUser sur un compte non vérifié', async () => {
    const squat = await userRepo.createUser({ nom: 'Squat', email: `s${tag}@test.invalid`, motDePasse: 'x', contact: '+98' + Date.now(), role: 'consommateur' });
    created.push(squat.id);
    const converted = await userRepo.convertToLightUser(squat.id, { nom: 'Awa', contactDigits: '98000', passwordHash: 'h' });
    assert.equal(converted.compteLeger, true);
    assert.equal(converted.email, '98000@compte-leger.invalid');
  });

  await t.test('markRefunded refuse un contact non échoué', async () => {
    const open = await contactRepo.findOpenBetween(seller.id, buyer.id);
    assert.equal(await contactRepo.markRefunded(open.id), false);
  });

  await t.test('expireWithPenalty ne pénalise qu\'une fois', async () => {
    const open = await contactRepo.findOpenBetween(seller.id, buyer.id);
    assert.equal(await contactRepo.expireWithPenalty(open.id, seller.id, 165), true);
    assert.equal(await contactRepo.expireWithPenalty(open.id, seller.id, 165), false);
    const after = await userRepo.findUserById(seller.id);
    const [[row]] = await pool.query('SELECT penalty_amount FROM users WHERE id = ?', [seller.id]);
    assert.equal(Number(row.penalty_amount), 165);
    assert.equal(after.suspended, true);
    assert.equal(await contactRepo.markRefunded(open.id), true);
    assert.equal(await contactRepo.markRefunded(open.id), false);
  });
});
