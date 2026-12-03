const jwt = require('jsonwebtoken');
const db = require('./db');
const { httpError } = require('./http');

const COOKIE = 'lc_token';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function publicUser(u) {
  return u ? { id: u.id, email: u.email, displayName: u.display_name, role: u.role } : null;
}

function setAuthCookie(res, user) {
  const token = jwt.sign({ uid: user.id }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_MS,
  });
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
}

// Attach req.user (or null). The role is read fresh from the database on every
// request, so removing an admin takes effect immediately.
async function loadUser(req, res, next) {
  req.user = null;
  const token = req.cookies && req.cookies[COOKIE];
  if (!token) return next();
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    clearAuthCookie(res);
    return next();
  }
  const { rows } = await db.query('SELECT id, email, display_name, role FROM users WHERE id = $1', [payload.uid]);
  req.user = rows[0] || null;
  next();
}

const isAdmin = (u) => !!u && (u.role === 'admin' || u.role === 'master');

function requireUser(req, res, next) {
  if (!req.user) throw httpError(401, 'Please log in first.');
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) throw httpError(401, 'Please log in first.');
  if (!isAdmin(req.user)) throw httpError(403, 'Admins only.');
  next();
}

function requireMaster(req, res, next) {
  if (!req.user) throw httpError(401, 'Please log in first.');
  if (req.user.role !== 'master') throw httpError(403, 'Only the Master Admin can do this.');
  next();
}

module.exports = {
  publicUser, setAuthCookie, clearAuthCookie, loadUser, requireUser, requireAdmin, requireMaster, isAdmin,
};
