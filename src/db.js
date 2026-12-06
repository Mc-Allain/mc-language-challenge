const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

let pool = null;

function getPool() {
  if (!pool) throw new Error('Database not initialised. Call db.init() first.');
  return pool;
}

function query(text, params) {
  return getPool().query(text, params);
}

// Run fn(client) inside a transaction.
async function transaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Connect, creating the database first if it doesn't exist yet.
async function connect(connectionString) {
  const candidate = new Pool({ connectionString });
  try {
    await candidate.query('SELECT 1');
    return candidate;
  } catch (err) {
    await candidate.end().catch(() => {});
    if (err.code !== '3D000') throw err; // 3D000 = database does not exist

    const url = new URL(connectionString);
    const dbName = decodeURIComponent(url.pathname.replace(/^\//, ''));
    url.pathname = '/postgres';
    const admin = new Pool({ connectionString: url.toString() });
    try {
      await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
      console.log(`Created database "${dbName}".`);
    } finally {
      await admin.end().catch(() => {});
    }
    return new Pool({ connectionString });
  }
}

async function ensureMasterAdmin() {
  const { rows } = await query("SELECT id FROM users WHERE role = 'master' LIMIT 1");
  if (rows.length) return;

  const email = String(process.env.MASTER_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.MASTER_ADMIN_PASSWORD || '');
  const name = String(process.env.MASTER_ADMIN_NAME || 'Master Admin').trim() || 'Master Admin';
  if (!email || !password) {
    console.warn('No Master Admin yet: set MASTER_ADMIN_EMAIL and MASTER_ADMIN_PASSWORD in .env and restart.');
    return;
  }
  if (password.length < 6) {
    console.warn('MASTER_ADMIN_PASSWORD must be at least 6 characters. Master Admin not created.');
    return;
  }

  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length) {
    await query("UPDATE users SET role = 'master' WHERE id = $1", [existing.rows[0].id]);
    console.log(`Existing user ${email} is now the Master Admin.`);
    return;
  }
  const hash = await bcrypt.hash(password, 10);
  await query(
    "INSERT INTO users (email, password_hash, display_name, role) VALUES ($1, $2, $3, 'master')",
    [email, hash, name]
  );
  console.log(`Master Admin created: ${email}`);
}

async function init() {
  pool = await connect(process.env.DATABASE_URL);
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  await ensureMasterAdmin();
}

const isReady = () => pool !== null;

async function close() {
  if (pool) await pool.end();
  pool = null;
}

module.exports = { init, close, query, transaction, getPool, isReady };
