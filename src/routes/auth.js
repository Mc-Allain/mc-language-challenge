const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { httpError, str } = require('../http');
const { publicUser, setAuthCookie, clearAuthCookie, requireUser } = require('../auth');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readEmail(v) {
  const email = str(v, 'Email', { max: 200 }).toLowerCase();
  if (!EMAIL_RE.test(email)) throw httpError(400, 'Please enter a valid email address.');
  return email;
}

function readPassword(v) {
  const password = v == null ? '' : String(v);
  if (password.length < 6) throw httpError(400, 'Password must be at least 6 characters.');
  if (password.length > 200) throw httpError(400, 'Password is too long.');
  return password;
}

router.post('/register', async (req, res) => {
  const body = req.body || {};
  const email = readEmail(body.email);
  const password = readPassword(body.password);
  const displayName = str(body.displayName, 'Name', { max: 60 });

  const exists = await db.query('SELECT 1 FROM users WHERE email = $1', [email]);
  if (exists.rows.length) throw httpError(409, 'An account with this email already exists. Try logging in.');

  const hash = await bcrypt.hash(password, 10);
  const { rows } = await db.query(
    "INSERT INTO users (email, password_hash, display_name, role) VALUES ($1, $2, $3, 'learner') RETURNING id, email, display_name, role",
    [email, hash, displayName]
  );
  setAuthCookie(res, rows[0]);
  res.status(201).json({ user: publicUser(rows[0]) });
});

router.post('/login', async (req, res) => {
  const body = req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const { rows } = await db.query(
    'SELECT id, email, display_name, role, password_hash FROM users WHERE email = $1',
    [email]
  );
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw httpError(401, 'Wrong email or password.');
  }
  setAuthCookie(res, user);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// Change your own password (needs the current one).
router.post('/password', requireUser, async (req, res) => {
  const body = req.body || {};
  const newPassword = readPassword(body.newPassword);
  const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!rows.length || !(await bcrypt.compare(String(body.currentPassword || ''), rows[0].password_hash))) {
    throw httpError(400, 'Your current password is not correct.');
  }
  if (await bcrypt.compare(newPassword, rows[0].password_hash)) {
    throw httpError(400, 'The new password must be different from the current one.');
  }
  const hash = await bcrypt.hash(newPassword, 10);
  await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
  res.json({ ok: true });
});

module.exports = router;
