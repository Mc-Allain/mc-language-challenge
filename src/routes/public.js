// Read-only routes anyone (guest or logged in) can use.
const express = require('express');
const db = require('../db');
const { httpError, toId } = require('../http');

const router = express.Router();

function publicLanguage(l) {
  return { id: l.id, name: l.name, code: l.code, flag: l.flag, description: l.description };
}

// All languages, with the ids of their challenges (used to show progress per language).
router.get('/languages', async (req, res) => {
  const [langs, chals] = await Promise.all([
    db.query('SELECT * FROM languages ORDER BY name'),
    db.query("SELECT id, language_id FROM challenges WHERE type <> 'divider' ORDER BY position, id"),
  ]);
  const byLang = new Map();
  for (const c of chals.rows) {
    if (!byLang.has(c.language_id)) byLang.set(c.language_id, []);
    byLang.get(c.language_id).push(c.id);
  }
  res.json({
    languages: langs.rows.map((l) => ({ ...publicLanguage(l), challengeIds: byLang.get(l.id) || [] })),
  });
});

// One language with its list of challenges (without their content).
// Dividers (type 'divider') are included: they are section headings, not playable challenges.
router.get('/languages/:id', async (req, res) => {
  const id = toId(req.params.id);
  const { rows } = await db.query('SELECT * FROM languages WHERE id = $1', [id]);
  if (!rows.length) throw httpError(404, 'Language not found.');
  const chals = await db.query(
    `SELECT id, title, type, difficulty, instructions, position
       FROM challenges WHERE language_id = $1 ORDER BY position, id`,
    [id]
  );
  res.json({ language: publicLanguage(rows[0]), challenges: chals.rows });
});

// One challenge with everything needed to play (and edit) it.
router.get('/challenges/:id', async (req, res) => {
  const id = toId(req.params.id);
  const { rows } = await db.query("SELECT * FROM challenges WHERE id = $1 AND type <> 'divider'", [id]);
  if (!rows.length) throw httpError(404, 'Challenge not found.');
  const c = rows[0];
  const [lang, siblings] = await Promise.all([
    db.query('SELECT * FROM languages WHERE id = $1', [c.language_id]),
    db.query("SELECT id FROM challenges WHERE language_id = $1 AND type <> 'divider' ORDER BY position, id", [c.language_id]),
  ]);
  const ids = siblings.rows.map((r) => r.id);
  const idx = ids.indexOf(c.id);
  res.json({
    challenge: {
      id: c.id,
      languageId: c.language_id,
      title: c.title,
      type: c.type,
      difficulty: c.difficulty,
      instructions: c.instructions,
      position: c.position,
      source: c.source,
      content: c.content,
      language: publicLanguage(lang.rows[0]),
      nextId: idx >= 0 && idx < ids.length - 1 ? ids[idx + 1] : null,
    },
  });
});

module.exports = router;
