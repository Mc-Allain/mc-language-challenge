require('dotenv').config({ quiet: true });

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const db = require('./src/db');
const { loadUser } = require('./src/auth');

const REQUIRED_ENV = ['DATABASE_URL', 'JWT_SECRET'];

function explainStartupError(err) {
  const hints = {
    ECONNREFUSED: 'Is PostgreSQL running? Check the host and port in DATABASE_URL.',
    ENOTFOUND: 'The database host in DATABASE_URL could not be found.',
    '28P01': 'PostgreSQL rejected the password. Check the user and password in DATABASE_URL.',
    '28000': 'PostgreSQL rejected the login. Check the user in DATABASE_URL.',
    '42501': 'The database user lacks permission. Create the database yourself or use a user that can.',
  };
  return hints[err.code] || '';
}

// Connect to the database and set up the tables once, the first time an API request needs it.
// Locally `npm start` does this before listening. On Vercel there is no startup step,
// so the first request does it, and a failed attempt is retried on the next request.
let ready = null;
function ensureReady() {
  if (db.isReady()) return Promise.resolve();
  if (!ready) {
    const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
    if (missing.length) {
      const err = new Error(`The server is missing ${missing.join(' and ')}. Set them as environment variables.`);
      err.status = 500;
      err.expose = true;
      return Promise.reject(err);
    }
    ready = db.init().catch((err) => {
      ready = null;
      console.error(`Database setup failed: ${err.message}`);
      const hint = explainStartupError(err);
      if (hint) console.error(hint);
      throw err;
    });
  }
  return ready;
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Only the API needs the database and the logged-in user; pages and files don't.
  app.use('/api', (req, res, next) => ensureReady().then(() => next(), next));
  app.use('/api', loadUser);

  app.use('/api/auth', require('./src/routes/auth'));
  app.use('/api/admin', require('./src/routes/admin'));
  app.use('/api/progress', require('./src/routes/progress'));
  app.use('/api', require('./src/routes/public'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // Locally this serves the pages. On Vercel, files in public/ are served by its CDN instead.
  app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (!err.expose) console.error(err);
    res.status(err.status || 500).json({ error: err.expose ? err.message : 'Something went wrong on the server.' });
  });
  return app;
}

const app = createApp();

async function main() {
  const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`Missing ${missing.join(' and ')}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  await ensureReady(); // fail fast with a clear message instead of on the first request
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`Language Challenge is running at http://localhost:${port}`));
}

// `npm start` / `node server.js`: connect, then listen on a port.
if (require.main === module) {
  main().catch((err) => {
    console.error(`Could not start: ${err.message}`);
    const hint = explainStartupError(err);
    if (hint) console.error(hint);
    process.exit(1);
  });
}

// Vercel imports this file and uses the exported Express app as a function.
module.exports = app;
module.exports.createApp = createApp;
