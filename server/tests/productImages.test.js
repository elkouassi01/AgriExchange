const test = require('node:test');
const assert = require('node:assert/strict');
const { addImagesToProduct } = require('../services/productImages');

const FILES = [{ buffer: Buffer.from('a') }, { buffer: Buffer.from('b') }];

const setup = ({ owner = 'seller-1' } = {}) => {
  const calls = { uploads: 0, added: [] };
  const deps = {
    isOwner: async (productId, sellerId) => productId === 'p1' && sellerId === owner,
    upload: async () => { calls.uploads++; return `https://img/${calls.uploads}.jpg`; },
    addImages: async (productId, urls) => { calls.added.push({ productId, urls }); },
  };
  return { deps, calls };
};

test('le propriétaire ajoute ses photos', async () => {
  const { deps, calls } = setup();
  const r = await addImagesToProduct({ productId: 'p1', sellerId: 'seller-1', files: FILES }, deps);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { success: true, images: ['https://img/1.jpg', 'https://img/2.jpg'] });
  assert.deepEqual(calls.added, [{ productId: 'p1', urls: ['https://img/1.jpg', 'https://img/2.jpg'] }]);
});

test('un autre agriculteur est refusé, et rien n\'est envoyé à Cloudinary', async () => {
  const { deps, calls } = setup();
  const r = await addImagesToProduct({ productId: 'p1', sellerId: 'intrus', files: FILES }, deps);
  assert.equal(r.status, 404);
  assert.equal(r.body.success, false);
  assert.equal(calls.uploads, 0);
  assert.equal(calls.added.length, 0);
});

test('produit inexistant : refusé sans envoi', async () => {
  const { deps, calls } = setup();
  const r = await addImagesToProduct({ productId: 'inconnu', sellerId: 'seller-1', files: FILES }, deps);
  assert.equal(r.status, 404);
  assert.equal(calls.uploads, 0);
});

test('aucune image : 400, comme avant', async () => {
  const { deps } = setup();
  const r = await addImagesToProduct({ productId: 'p1', sellerId: 'seller-1', files: [] }, deps);
  assert.deepEqual(r, { status: 400, body: { success: false, message: 'Aucune image fournie' } });
});
