// Creates the database (if needed), applies src/schema.sql and creates the Master Admin.
// Safe to run any number of times. Run with: npm run migrate
require('dotenv').config({ quiet: true });
const db = require('../src/db');

async function migrate() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.');
  await db.init();
  const { rows } = await db.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
  );
  console.log('Database is up to date. Tables:');
  for (const { table_name: name } of rows) {
    const count = await db.query(`SELECT count(*)::int AS n FROM "${name}"`);
    console.log(`  ${name.padEnd(12)} ${count.rows[0].n} rows`);
  }
}

migrate()
  .catch((err) => {
    console.error(`Migration failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => db.close());
