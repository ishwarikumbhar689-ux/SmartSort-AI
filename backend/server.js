const path = require('path');
const dns = require('node:dns');

dns.setDefaultResultOrder('ipv4first');
// Use public DNS so the mongodb+srv:// lookup isn't refused by your network
dns.setServers(['8.8.8.8', '1.1.1.1']);

require('dotenv').config({ path: path.join(__dirname, '.env'), override: true });

const app = require('./src/app');
const { connectDB } = require('./src/config/db');

const PORT = process.env.PORT || 5000;

async function start() {
  try {
    await connectDB();
  } catch (err) {
    console.error('❌ MongoDB connection failed:', err.message);
    process.exit(1);
  }

  const server = app.listen(PORT, () => {
    console.log(`SmartSort AI backend running on http://localhost:${PORT}`);

    if (!process.env.GEMINI_API_KEY) {
      console.warn('⚠️ GEMINI_API_KEY not set — /api/compare will return 503 until it is configured.');
    } else {
      const keyPrefix = process.env.GEMINI_API_KEY.slice(0, 6);
      console.log(`🔑 Loaded GEMINI_API_KEY starting with: ${keyPrefix}...`);
    }
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`❌ Port ${PORT} is already in use. Run 'npx kill-port ${PORT}' or pick a different port.`);
      process.exit(1);
    } else {
      throw err;
    }
  });
}

start();