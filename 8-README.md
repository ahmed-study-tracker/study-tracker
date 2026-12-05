# Study tracker

Node 22, Express, Postgres. Arabic (Egyptian) UI, accounts, public profiles, study groups with chat.

Env: `DATABASE_URL` (Postgres, required in production), `NODE_ENV=production`, `PORT` (set by host), optional `REGISTER_LIMIT_PER_HOUR`.
Without `DATABASE_URL` it uses an embedded local database in `./data` (dev only).

Run: `npm install && npm start`. Test: `npm test`.

Deploy: push to GitHub, create a Neon Postgres project, create a Render web service from the repo (build `npm install`, start `node server.js`), set `DATABASE_URL` to the Neon connection string.
