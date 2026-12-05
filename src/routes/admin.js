const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const Formats = require('../../public/js/formats');
const { httpError, toId, str } = require('../http');
const { requireAdmin, requireMaster } = require('../auth');

const router = express.Router();
router.use(requireAdmin);

const DIFFICULTIES = ['easy', 'medium', 'hard'];

function uniqueViolation(err, message) {
  if (err && err.code === '23505') throw httpError(409, message);
  throw err;
}

/* ---------- Languages ---------- */

function readLanguage(body = {}) {
  const code = str(body.code, 'Language code', { max: 20, required: false });
  if (code && !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(code)) {
    throw httpError(400, 'Language code should look like "es", "fr" or "pt-BR".');
  }
  return {
    name: str(body.name, 'Name', { max: 100 }),
    code,
    flag: str(body.flag, 'Flag', { max: 16, required: false }),
    description: str(body.description, 'Description', { max: 1000, required: false }),
  };
}

router.post('/languages', async (req, res) => {
  const l = readLanguage(req.body);
  const { rows } = await db
    .query(
      'INSERT INTO languages (name, code, flag, description) VALUES ($1, $2, $3, $4) RETURNING *',
      [l.name, l.code, l.flag, l.description]
    )
    .catch((e) => uniqueViolation(e, 'A language with this name already exists.'));
  res.status(201).json({ language: rows[0] });
});

router.put('/languages/:id', async (req, res) => {
  const id = toId(req.params.id);
  const l = readLanguage(req.body);
  const { rows } = await db
    .query(
      'UPDATE languages SET name = $1, code = $2, flag = $3, description = $4 WHERE id = $5 RETURNING *',
      [l.name, l.code, l.flag, l.description, id]
    )
    .catch((e) => uniqueViolation(e, 'A language with this name already exists.'));
  if (!rows.length) throw httpError(404, 'Language not found.');
  res.json({ language: rows[0] });
});

router.delete('/languages/:id', async (req, res) => {
  const id = toId(req.params.id);
  const { rowCount } = await db.query('DELETE FROM languages WHERE id = $1', [id]);
  if (!rowCount) throw httpError(404, 'Language not found.');
  res.json({ ok: true });
});

// Save the order of a language's challenges: { ids: [challengeId, ...] } from first to last.
router.put('/languages/:id/order', async (req, res) => {
  const id = toId(req.params.id);
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number) : null;
  if (!ids || !ids.every((n) => Number.isInteger(n) && n > 0) || new Set(ids).size !== ids.length) {
    throw httpError(400, 'Invalid order.');
  }
  await db.transaction(async (client) => {
    const { rows } = await client.query('SELECT id FROM challenges WHERE language_id = $1', [id]);
    const current = new Set(rows.map((r) => r.id));
    if (current.size !== ids.length || !ids.every((n) => current.has(n))) {
      throw httpError(409, 'The challenge list has changed. Reload the page and try again.');
    }
    for (let i = 0; i < ids.length; i++) {
      await client.query('UPDATE challenges SET position = $1 WHERE id = $2', [i + 1, ids[i]]);
    }
  });
  res.json({ ok: true });
});

/* ---------- Dividers ----------
 * A divider is a section heading in a language's challenge list. It is stored in the
 * challenges table (type 'divider') so it can be ordered and dragged like a challenge,
 * but it can't be played and doesn't count towards progress. Delete it with DELETE /challenges/:id.
 */

// Body: { title, beforeId? , afterId? }: place the divider above or below that row; neither = at the end.
router.post('/languages/:id/dividers', async (req, res) => {
  const id = toId(req.params.id);
  const body = req.body || {};
  const title = str(body.title, 'Divider title', { max: 150 });
  let anchor = null;
  if (body.beforeId != null) anchor = { id: toId(body.beforeId, 'row'), above: true };
  else if (body.afterId != null) anchor = { id: toId(body.afterId, 'row'), above: false };

  const lang = await db.query('SELECT 1 FROM languages WHERE id = $1', [id]);
  if (!lang.rows.length) throw httpError(404, 'Language not found.');

  const newId = await db.transaction(async (client) => {
    const order = (await client.query('SELECT id FROM challenges WHERE language_id = $1 ORDER BY position, id', [id])).rows.map((r) => r.id);
    let index = order.length;
    if (anchor) {
      const i = order.indexOf(anchor.id);
      if (i < 0) throw httpError(409, 'That row is no longer in this language. Reload the page and try again.');
      index = anchor.above ? i : i + 1;
    }
    const inserted = (await client.query(
      `INSERT INTO challenges (language_id, title, type, source, content, position, created_by)
       VALUES ($1, $2, 'divider', '', '{}', 0, $3) RETURNING id`,
      [id, title, req.user.id]
    )).rows[0].id;
    order.splice(index, 0, inserted);
    for (let i = 0; i < order.length; i++) {
      await client.query('UPDATE challenges SET position = $1 WHERE id = $2', [i + 1, order[i]]);
    }
    return inserted;
  });
  res.status(201).json({ id: newId });
});

router.put('/dividers/:id', async (req, res) => {
  const id = toId(req.params.id);
  const title = str(req.body && req.body.title, 'Divider title', { max: 150 });
  const { rowCount } = await db.query(
    "UPDATE challenges SET title = $1, updated_at = now() WHERE id = $2 AND type = 'divider'",
    [title, id]
  );
  if (!rowCount) throw httpError(404, 'Divider not found.');
  res.json({ id });
});

/* ---------- Challenges ---------- */

async function readChallenge(body = {}) {
  const languageId = toId(body.languageId, 'language');
  const lang = await db.query('SELECT 1 FROM languages WHERE id = $1', [languageId]);
  if (!lang.rows.length) throw httpError(400, 'That language does not exist.');

  const type = String(body.type || '');
  if (!Formats.TYPES[type]) throw httpError(400, 'Unknown challenge type.');

  const difficulty = DIFFICULTIES.includes(body.difficulty) ? body.difficulty : 'easy';
  const position = Number.isInteger(Number(body.position)) ? Number(body.position) : 0;
  const source = str(body.source, 'Content', { max: 50000 });

  let content;
  try {
    content = Formats.parse(type, source);
  } catch (e) {
    throw httpError(400, e.message);
  }

  return {
    languageId,
    type,
    difficulty,
    position,
    source,
    content,
    title: str(body.title, 'Title', { max: 150 }),
    instructions: str(body.instructions, 'Instructions', { max: 1000, required: false }),
  };
}

router.post('/challenges', async (req, res) => {
  const c = await readChallenge(req.body);
  const { rows } = await db.query(
    `INSERT INTO challenges (language_id, title, type, difficulty, instructions, source, content, position, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [c.languageId, c.title, c.type, c.difficulty, c.instructions, c.source, JSON.stringify(c.content), c.position, req.user.id]
  );
  res.status(201).json({ id: rows[0].id });
});

router.put('/challenges/:id', async (req, res) => {
  const id = toId(req.params.id);
  const c = await readChallenge(req.body);
  const { rowCount } = await db.query(
    `UPDATE challenges SET language_id = $1, title = $2, type = $3, difficulty = $4, instructions = $5,
            source = $6, content = $7, position = $8, updated_at = now()
      WHERE id = $9 AND type <> 'divider'`,
    [c.languageId, c.title, c.type, c.difficulty, c.instructions, c.source, JSON.stringify(c.content), c.position, id]
  );
  if (!rowCount) throw httpError(404, 'Challenge not found.');
  res.json({ id });
});

router.delete('/challenges/:id', async (req, res) => {
  const id = toId(req.params.id);
  const { rowCount } = await db.query('DELETE FROM challenges WHERE id = $1', [id]);
  if (!rowCount) throw httpError(404, 'Challenge not found.');
  res.json({ ok: true });
});

/* ---------- Admins (Master Admin only) ---------- */

router.get('/admins', requireMaster, async (req, res) => {
  const { rows } = await db.query(
    "SELECT id, email, display_name, role, created_at FROM users WHERE role IN ('master', 'admin') ORDER BY role DESC, display_name"
  );
  res.json({
    admins: rows.map((u) => ({ id: u.id, email: u.email, displayName: u.display_name, role: u.role, createdAt: u.created_at })),
  });
});

// Add an admin: promotes an existing account, or creates a new one.
router.post('/admins', requireMaster, async (req, res) => {
  const body = req.body || {};
  const email = str(body.email, 'Email', { max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Please enter a valid email address.');

  const existing = await db.query('SELECT id, role FROM users WHERE email = $1', [email]);
  if (existing.rows.length) {
    const u = existing.rows[0];
    if (u.role !== 'learner') throw httpError(409, 'This account is already an admin.');
    await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [u.id]);
    return res.json({ promoted: true });
  }

  const displayName = str(body.displayName, 'Name', { max: 60 });
  const password = String(body.password || '');
  if (password.length < 6) throw httpError(400, 'Password must be at least 6 characters (needed for a new account).');
  const hash = await bcrypt.hash(password, 10);
  await db.query(
    "INSERT INTO users (email, password_hash, display_name, role) VALUES ($1, $2, $3, 'admin')",
    [email, hash, displayName]
  );
  res.status(201).json({ created: true });
});

// Remove admin rights (the account stays, as a learner).
router.delete('/admins/:id', requireMaster, async (req, res) => {
  const id = toId(req.params.id);
  const { rowCount } = await db.query("UPDATE users SET role = 'learner' WHERE id = $1 AND role = 'admin'", [id]);
  if (!rowCount) throw httpError(404, 'Admin not found (the Master Admin cannot be removed).');
  res.json({ ok: true });
});

module.exports = router;
