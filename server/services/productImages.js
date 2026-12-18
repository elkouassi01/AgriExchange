// Ajout de photos à la galerie d'une denrée : réservé à son vendeur.
// La propriété est vérifiée AVANT l'envoi à Cloudinary, pour ne jamais stocker
// les images de quelqu'un qui n'a pas le droit de modifier cette denrée.

const NOT_ALLOWED = "Denrée introuvable ou vous n'êtes pas autorisé à la modifier";

const defaultDeps = () => {
  const repo = require('../repositories/mysqlProductRepository');
  return {
    isOwner: repo.isProductOwnedBy,
    upload: require('../utils/productImageUpload').uploadImageBuffer,
    addImages: repo.addProductImages,
  };
};

const addImagesToProduct = async ({ productId, sellerId, files }, deps = defaultDeps()) => {
  if (!files || files.length === 0) {
    return { status: 400, body: { success: false, message: 'Aucune image fournie' } };
  }
  if (!(await deps.isOwner(productId, sellerId))) {
    return { status: 404, body: { success: false, message: NOT_ALLOWED } };
  }

  const images = [];
  for (const file of files) {
    images.push(await deps.upload(file.buffer));
  }
  await deps.addImages(productId, images);
  return { status: 200, body: { success: true, images } };
};

module.exports = { addImagesToProduct };
