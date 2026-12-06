// Progress for logged-in users (guests keep theirs in the browser's localStorage).
const express = require('express');
const db = require('../db');
const { httpError, toId } = require('../http');
const { requireUser } = require('../auth');

const router = express.Router();
router.use(requireUser);

const clampInt = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v) || 0)));

// Same shape as the guest progress in localStorage: { [challengeId]: {...} }
router.get('/', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM progress WHERE user_id = $1', [req.user.id]);
  const progress = {};
  for (const r of rows) {
    progress[r.challenge_id] = {
      bestPercent: r.best_percent,
      lastScore: r.last_score,
      lastMax: r.last_max,
      attempts: r.attempts,
      updatedAt: r.updated_at,
    };
  }
  res.json({ progress });
});

// Record one finished attempt.
router.post('/', async (req, res) => {
  const body = req.body || {};
  const challengeId = toId(body.challengeId, 'challenge');
  const max = Number(body.max);
  const score = Number(body.score);
  if (!Number.isInteger(max) || max <= 0 || !Number.isInteger(score) || score < 0 || score > max) {
    throw httpError(400, 'Invalid score.');
  }
  const exists = await db.query("SELECT 1 FROM challenges WHERE id = $1 AND type <> 'divider'", [challengeId]);
  if (!exists.rows.length) throw httpError(404, 'Challenge not found.');

  const percent = Math.round((score * 100) / max);
  await db.query(
    `INSERT INTO progress (user_id, challenge_id, best_percent, last_score, last_max, attempts, updated_at, completed_at)
     VALUES ($1, $2, $3, $4, $5, 1, now(), CASE WHEN $3 >= 100 THEN now() END)
     ON CONFLICT (user_id, challenge_id) DO UPDATE SET
       best_percent = GREATEST(progress.best_percent, EXCLUDED.best_percent),
       last_score = EXCLUDED.last_score,
       last_max = EXCLUDED.last_max,
       -- Attempts stop counting once the quiz has been done at 100% (used by the leaderboard).
       attempts = CASE WHEN progress.best_percent >= 100 THEN progress.attempts ELSE progress.attempts + 1 END,
       -- The first time it reaches 100% is kept for good (leaderboard tie-breaker).
       completed_at = COALESCE(progress.completed_at, EXCLUDED.completed_at),
       updated_at = now()`,
    [req.user.id, challengeId, percent, score, max]
  );
  res.json({ ok: true, percent });
});

// Merge a guest's localStorage progress into the account (after login/sign-up).
router.post('/import', async (req, res) => {
  const incoming = (req.body && req.body.progress) || {};
  if (typeof incoming !== 'object' || Array.isArray(incoming)) throw httpError(400, 'Invalid progress data.');

  const entries = Object.entries(incoming)
    .map(([id, p]) => ({ id: Number(id), p: p || {} }))
    .filter((e) => Number.isInteger(e.id) && e.id > 0)
    .slice(0, 5000);
  if (!entries.length) return res.json({ imported: 0 });

  const ids = entries.map((e) => e.id);
  const placeholders = ids.map((_, i) => `$${i + 1}`).join(', ');
  const valid = await db.query(`SELECT id FROM challenges WHERE type <> 'divider' AND id IN (${placeholders})`, ids);
  const validIds = new Set(valid.rows.map((r) => r.id));

  let imported = 0;
  await db.transaction(async (client) => {
    for (const { id, p } of entries) {
      if (!validIds.has(id)) continue;
      const best = clampInt(p.bestPercent, 0, 100);
      const lastMax = clampInt(p.lastMax, 0, 100000);
      const lastScore = clampInt(p.lastScore, 0, lastMax);
      const attempts = clampInt(p.attempts, 1, 100000);
      await client.query(
        // A guest's completion time comes from their browser and can't be trusted, so a quiz
        // they finished as a guest counts as completed when it is saved to their account.
        `INSERT INTO progress (user_id, challenge_id, best_percent, last_score, last_max, attempts, updated_at, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, now(), CASE WHEN $3 >= 100 THEN now() END)
         ON CONFLICT (user_id, challenge_id) DO UPDATE SET
           best_percent = GREATEST(progress.best_percent, EXCLUDED.best_percent),
           attempts = CASE WHEN progress.best_percent >= 100 THEN progress.attempts ELSE progress.attempts + EXCLUDED.attempts END,
           completed_at = COALESCE(progress.completed_at, EXCLUDED.completed_at),
           updated_at = now()`,
        [req.user.id, id, best, lastScore, lastMax, attempts]
      );
      imported++;
    }
  });
  res.json({ imported });
});

module.exports = router;
