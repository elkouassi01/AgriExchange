// Photo de galerie d'une denrée : redimensionnée (1200 px max) puis envoyée à Cloudinary
const sharp = require('sharp');
const { cloudinary } = require('../config/upload');

const uploadImageBuffer = async (buffer) => {
  const processed = await sharp(buffer)
    .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();

  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream({ folder: 'farm_products' }, (err, result) => {
        if (err) return reject(err);
        resolve(result.secure_url);
      })
      .end(processed);
  });
};

module.exports = { uploadImageBuffer };
