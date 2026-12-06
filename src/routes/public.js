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

// Leaderboard of logged-in players (guests keep progress in their browser, so they can't be ranked).
// Score: share of quizzes accomplished (best score 100%). Study pages and dividers aren't quizzes.
// Ties: 1) fewer average attempts per quiz played, 2) reached the score earlier, i.e. the time
// the player's latest quiz was first completed at 100%. ?languageId=… limits it to one language.
const NOT_QUIZ = "('study', 'divider')";
const LEADERBOARD_SIZE = 50;

router.get('/leaderboard', async (req, res) => {
  const languageId = req.query.languageId ? toId(req.query.languageId, 'language') : null;
  const where = languageId ? 'AND c.language_id = $1' : '';
  const params = languageId ? [languageId] : [];

  const [total, rows] = await Promise.all([
    db.query(`SELECT count(*)::int AS n FROM challenges c WHERE c.type NOT IN ${NOT_QUIZ} ${where}`, params),
    db.query(
      `SELECT p.user_id, u.display_name, p.best_percent, p.attempts, p.completed_at
         FROM progress p
         JOIN challenges c ON c.id = p.challenge_id
         JOIN users u ON u.id = p.user_id
        WHERE c.type NOT IN ${NOT_QUIZ} ${where}`,
      params
    ),
  ]);
  const totalQuizzes = total.rows[0].n;

  const players = new Map();
  for (const r of rows.rows) {
    if (!players.has(r.user_id)) players.set(r.user_id, { id: r.user_id, name: r.display_name, played: 0, accomplished: 0, attempts: 0, reachedAt: null });
    const p = players.get(r.user_id);
    p.played++;
    p.attempts += r.attempts;
    if (r.best_percent >= 100) {
      p.accomplished++;
      // The player reached their current score when they completed their latest quiz.
      const t = r.completed_at ? new Date(r.completed_at).getTime() : null;
      if (t !== null && (p.reachedAt === null || t > p.reachedAt)) p.reachedAt = t;
    }
  }

  // Players with no time yet (nothing completed) go after those with one.
  const byTime = (a, b) => (a.reachedAt ?? Infinity) - (b.reachedAt ?? Infinity);
  const ranked = [...players.values()]
    .map((p) => ({
      id: p.id,
      name: p.name,
      accomplished: p.accomplished,
      played: p.played,
      percent: totalQuizzes ? Math.round((p.accomplished * 1000) / totalQuizzes) / 10 : 0,
      avgAttempts: Math.round((p.attempts / p.played) * 100) / 100,
      reachedAt: p.reachedAt,
    }))
    .sort((a, b) => b.percent - a.percent || a.avgAttempts - b.avgAttempts || byTime(a, b) || a.name.localeCompare(b.name));

  // Only players equal on all three (percentage, average attempts, time) share a rank (1, 2, 2, 4…).
  ranked.forEach((p, i) => {
    const prev = ranked[i - 1];
    const same = prev && prev.percent === p.percent && prev.avgAttempts === p.avgAttempts && prev.reachedAt === p.reachedAt;
    p.rank = same ? prev.rank : i + 1;
  });
  for (const p of ranked) p.reachedAt = p.reachedAt === null ? null : new Date(p.reachedAt).toISOString();

  const me = req.user ? ranked.find((p) => p.id === req.user.id) || null : null;
  const strip = ({ id, ...rest }) => rest; // don't send user ids
  res.json({
    totalQuizzes,
    players: ranked.slice(0, LEADERBOARD_SIZE).map((p) => ({ ...strip(p), isMe: !!req.user && p.id === req.user.id })),
    me: me ? { ...strip(me), isMe: true } : null,
    rankedPlayers: ranked.length,
  });
});

module.exports = router;
