CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'learner' CHECK (role IN ('master', 'admin', 'learner')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS languages (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  code        TEXT NOT NULL DEFAULT '',
  flag        TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS challenges (
  id           SERIAL PRIMARY KEY,
  language_id  INTEGER NOT NULL REFERENCES languages(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  type         TEXT NOT NULL,
  difficulty   TEXT NOT NULL DEFAULT 'easy',
  instructions TEXT NOT NULL DEFAULT '',
  source       TEXT NOT NULL,
  content      JSONB NOT NULL,
  position     INTEGER NOT NULL DEFAULT 0,
  created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS challenges_language_idx ON challenges (language_id);

CREATE TABLE IF NOT EXISTS progress (
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  best_percent INTEGER NOT NULL DEFAULT 0,
  last_score   INTEGER NOT NULL DEFAULT 0,
  last_max     INTEGER NOT NULL DEFAULT 0,
  attempts     INTEGER NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, challenge_id)
);

-- When the quiz was first completed at 100% (set once, never moved). Used to break leaderboard ties.
ALTER TABLE progress ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
-- Rows already at 100% before this column existed: the last update is the best estimate we have.
UPDATE progress SET completed_at = updated_at WHERE best_percent >= 100 AND completed_at IS NULL;
