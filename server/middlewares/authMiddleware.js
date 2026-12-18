// Alias — toute la logique est dans auth.js (source de vérité unique)
const { protect, authorize, generateToken } = require('./auth');

module.exports = { protect, authorize, generateToken };
