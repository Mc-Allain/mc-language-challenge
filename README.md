# Language Challenge

A simple web app for language practice. Admins add **languages** and **challenges**. Learners play them as a guest or with an account.

Tech stack: plain HTML/CSS/JavaScript in the browser, plus Node.js (Express) and PostgreSQL on the server. There is no build step.

## Setup

1. Install the packages:
   ```
   npm install
   ```
2. Copy `.env.example` to `.env`. Fill in your PostgreSQL connection (`DATABASE_URL`), a long random `JWT_SECRET`, and the Master Admin's email and password.
   The database is created automatically if it doesn't exist yet.
3. Create the tables and the Master Admin. This is safe to run again. `npm start` also does it automatically.
   ```
   npm run migrate
   ```
4. Optional: add a sample Spanish language with one challenge of every type:
   ```
   npm run seed
   ```
5. Start the app:
   ```
   npm start
   ```
   Then open http://localhost:3000. Use `npm run dev` instead to restart automatically when files change.

## Deploying to Vercel

Vercel runs `server.js` as a single function: the file exports the Express app, and the database is set up on the first API request. Files in `public/` are served by Vercel's CDN.

- **Framework Preset:** Express (or Other). **Root Directory:** `./`
- **Build Command / Output Directory / Install Command:** leave them on their defaults, with no overrides. There is no build step.
- **Environment Variables:** `DATABASE_URL` (a hosted PostgreSQL, such as Neon or Supabase, because `localhost` isn't reachable from Vercel), `JWT_SECRET`, `MASTER_ADMIN_EMAIL`, `MASTER_ADMIN_PASSWORD`, `MASTER_ADMIN_NAME`.
- The hosted database must already exist (hosted providers create it for you).

**Copy your local data (languages, challenges, users, progress) to the hosted database.** Use PostgreSQL's own tools. Replace the two connection strings, and note that the second one usually needs `?sslmode=require`:

```
pg_dump --no-owner --no-privileges "postgres://USER:PASSWORD@localhost:5432/language_challenge" > backup.sql
psql "postgres://USER:PASSWORD@HOST/DBNAME?sslmode=require" -f backup.sql
```

Run this before the first visit to the deployed site, while the hosted database is still empty. Once a request has created the tables, the import will clash with them.

## Roles

| Role | Can do |
|---|---|
| **Master Admin** | Everything, plus add and remove admins (Admin → Admins). Created from `.env` the first time the server starts. |
| **Admin** | Add, edit and delete languages and challenges. |
| **Learner** | Play challenges. Progress is saved in PostgreSQL. |
| **Guest** | Play challenges without an account. Progress is saved in the browser's localStorage. |

Anyone who is logged in can change their password on **My account** (click your name in the header).

When a guest logs in or signs up, their progress from that browser is moved into their account.

**Leaderboard** (`/leaderboard.html`, overall or per language): logged-in players are ranked by the share of quizzes they have completed with 100%. Study pages don't count. Ties go to fewer average attempts per quiz played, and then to whoever reached the score first (the first time their latest quiz hit 100%). Once a player scores 100% on a quiz, replaying it no longer adds attempts.

## Challenge types

Admins write each challenge in a simple text format. The editor shows help, an example and a live check for each type, and there is a Preview button.

| Type | Format |
|---|---|
| 📚 Study | Not a quiz: a page to read before a challenge. `item = explanation` lines become a table, `# Heading` lines become headings, and other lines become notes |
| 🃏 Flashcards | `front = back`, one per line |
| 🔤 Vocabulary quiz | `word = meaning`, one per line (at least 4 recommended) |
| ✏️ Fill in the blank | `Yo [soy] estudiante.` Use `[a\|b]` for other accepted answers |
| ❓ Quiz (multiple choice) | Question line, then `* correct` and `- wrong` options, and optionally `> explanation`. Put an empty line between questions |
| 💬 Complete the conversation | `Ana: ¿Cómo [estás]?`, one line per turn |
| 📖 Reading comprehension | The text, then a line with `---`, then quiz questions |
| 👂 Listening comprehension | Same format as reading comprehension. The text is read aloud and only shown after answering |
| ⌨️ Read & type | One sentence per line, optionally `= translation` |
| 🗣️ Read aloud | One sentence per line, optionally `= translation`. The learner reads it into the microphone and the words they got right turn green |
| 🎧 Listen & type | One sentence per line. The browser reads it aloud using the language code |
| 🌐 Translate into English | `sentence => English \| other accepted English` |
| 🔗 Match the pairs | `left = right`, one per line |
| 🧩 Put the words in order | One sentence per line. Use `/` to split words in languages without spaces |

Answers ignore case, punctuation and extra spaces. A missing accent counts as correct, with a hint.

**Audio:** read-aloud and listening use the browser's built-in voices, picked by the language's code (e.g. `ko`). Voices vary by browser and computer; Microsoft Edge has the widest choice.
**Speech checking (Read aloud):** uses the browser's speech recognition, which works in Chrome and Edge. It needs microphone permission and an internet connection, because the browser sends the audio to Google (Chrome) or Microsoft (Edge) to turn it into text. The app doesn't store any audio. A sentence passes when at least 80% of its words match. In other browsers, learners check themselves.

**Order and dividers:** in Admin → Challenges, drag the rows (or use the arrow keys on a row's ⠿ handle) to change the order. **+ Add divider** adds a section heading (such as "Hangeul letters") that groups the challenges below it. Learners see it as a heading with its own "x of y done", and dividers can't be played or counted as progress.

**Adding a new type:** add an entry to `TYPES` in `public/js/formats.js` (label, help, example, `parse`, `describe`). Then add a renderer with the same key in `public/js/player.js`.

## Project layout

```
server.js               Express app and startup
src/db.js               PostgreSQL connection, schema setup, Master Admin creation
src/schema.sql          Tables: users, languages, challenges, progress
src/auth.js             Login cookie (JWT) and role checks
src/routes/             auth, public (read-only), admin, progress
scripts/seed.js         Sample data
public/                 HTML pages, CSS and browser JavaScript
  js/formats.js         Challenge formats, shared by browser and server
  js/player.js          Plays every challenge type
  js/app.js             API calls, header, guest progress
```
