// Untuk Vercel (serverless). Catatan: filesystem Vercel sementara,
// database SQLite di /tmp bisa hilang saat instance berganti.
// Untuk ujian sungguhan lebih disarankan Render/Railway/VPS (lihat README).
process.env.DB_PATH = process.env.DB_PATH || '/tmp/data.db';
module.exports = require('../server.js');
