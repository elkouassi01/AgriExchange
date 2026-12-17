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
  const { ensureContactRelaySchema } = require('../../utils/dbMigrations');
  const contactRepo = require('../../repositories/mysqlContactRequestRepository');
  const userRepo = require('../../repositories/mysqlUserRepository');
  const pool = getMysqlPool();
  await ensureContactRelaySchema();

  const tag = randomUUID().slice(0, 8);
  const seller = await userRepo.createUser({ nom: 'Vendeur ' + tag, email: `v${tag}@test.invalid`, motDePasse: 'x', contact: `+225 07 ${tag.replace(/\D/g, '').padEnd(8, '1').slice(0, 8)}`, role: 'agriculteur' });
  const buyer = await userRepo.createLightUser({ nom: 'Client ' + tag, contactDigits: '99' + Date.now(), passwordHash: 'x' });
  t.after(async () => {
    await pool.query('DELETE FROM contact_requests WHERE seller_id = ?', [seller.id]);
    await pool.query('DELETE FROM users WHERE id IN (?, ?)', [seller.id, buyer.id]);
    await pool.end();
  });

  await t.test('insertIfAbsent : un seul contact par paiement', async () => {
    const data = { paymentId: 'PVTEST' + tag, productId: 'p1', productNom: 'Tomates', sellerId: seller.id, sellerPhone: seller.contact, buyerId: buyer.id, buyerPhone: buyer.contact, buyerEmail: null, amount: 150, expiresAt: new Date(Date.now() + 3600e3) };
    const first = await contactRepo.insertIfAbsent(data);
    const second = await contactRepo.insertIfAbsent(data);
    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(second.id, first.id);
  });

  await t.test('findUserByNormalizedContact ignore le format', async () => {
    const found = await userRepo.findUserByNormalizedContact(seller.contact.replace(/\D/g, ''));
    assert.equal(found && found.id, seller.id);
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
