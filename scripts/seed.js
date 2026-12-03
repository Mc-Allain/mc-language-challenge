// Adds a sample "Spanish" language with one challenge of every type.
// Run with: npm run seed   (safe to run again; it skips if Spanish already exists)
require('dotenv').config({ quiet: true });
const db = require('../src/db');
const Formats = require('../public/js/formats');

async function seed() {
  await db.init();
  const existing = await db.query('SELECT id FROM languages WHERE name = $1', ['Spanish']);
  if (existing.rows.length) {
    console.log('A "Spanish" language already exists. Nothing to do.');
    return;
  }
  const { rows } = await db.query(
    'INSERT INTO languages (name, code, flag, description) VALUES ($1, $2, $3, $4) RETURNING id',
    ['Spanish', 'es', '🇪🇸', 'Sample language with one challenge of every type.']
  );
  const langId = rows[0].id;
  let position = 1;
  for (const [type, t] of Object.entries(Formats.TYPES)) {
    const content = Formats.parse(type, t.example);
    await db.query(
      `INSERT INTO challenges (language_id, title, type, difficulty, source, content, position)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [langId, t.sampleTitle, type, 'easy', t.example, JSON.stringify(content), position++]
    );
  }
  console.log(`Added "Spanish" with ${position - 1} sample challenges.`);
}

seed()
  .catch((err) => {
    console.error(`Seeding failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => db.close());
