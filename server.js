require('dotenv').config({ quiet: true });

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const db = require('./src/db');
const { loadUser } = require('./src/auth');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(loadUser);

  app.use('/api/auth', require('./src/routes/auth'));
  app.use('/api/admin', require('./src/routes/admin'));
  app.use('/api/progress', require('./src/routes/progress'));
  app.use('/api', require('./src/routes/public'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (!err.expose) console.error(err);
    res.status(err.status || 500).json({ error: err.expose ? err.message : 'Something went wrong on the server.' });
  });
  return app;
}

function explainStartupError(err) {
  const hints = {
    ECONNREFUSED: 'Is PostgreSQL running? Check the host and port in DATABASE_URL.',
    '28P01': 'PostgreSQL rejected the password. Check the user and password in DATABASE_URL.',
    '28000': 'PostgreSQL rejected the login. Check the user in DATABASE_URL.',
    '42501': 'The database user lacks permission. Create the database yourself or use a user that can.',
  };
  return hints[err.code] || '';
}

async function main() {
  const missing = ['DATABASE_URL', 'JWT_SECRET'].filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`Missing ${missing.join(' and ')}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  await db.init();
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`Language Challenge is running at http://localhost:${port}`));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`Could not start: ${err.message}`);
    const hint = explainStartupError(err);
    if (hint) console.error(hint);
    process.exit(1);
  });
}

module.exports = { createApp };
