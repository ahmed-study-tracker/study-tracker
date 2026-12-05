// Postgres everywhere. With DATABASE_URL it uses a real Postgres server (production).
// Without it, it runs an embedded Postgres (PGlite) stored in ./data, for local use and tests.
import pg from 'pg';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  tz TEXT NOT NULL DEFAULT 'Africa/Cairo',
  created_at BIGINT NOT NULL
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_v BIGINT NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS user_state (
  user_id BIGINT PRIMARY KEY REFERENCES users(id),
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS study_sessions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  day TEXT NOT NULL,
  start_ms BIGINT NOT NULL,
  end_ms BIGINT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  manual BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at BIGINT
);
CREATE INDEX IF NOT EXISTS study_sessions_user_day ON study_sessions (user_id, day);
CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS groups (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL UNIQUE,
  owner_id BIGINT NOT NULL REFERENCES users(id),
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id BIGINT NOT NULL REFERENCES groups(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  joined_at BIGINT NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS group_members_user ON group_members (user_id);
CREATE TABLE IF NOT EXISTS group_messages (
  id BIGSERIAL PRIMARY KEY,
  group_id BIGINT NOT NULL REFERENCES groups(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  deleted_at BIGINT
);
CREATE INDEX IF NOT EXISTS group_messages_group ON group_messages (group_id, id);
CREATE TABLE IF NOT EXISTS backups (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  created_at BIGINT NOT NULL,
  reason TEXT NOT NULL,
  data TEXT NOT NULL
);
`;

const num = v => Number(v);

export async function openDb() {
  if (process.env.DATABASE_URL) {
    pg.types.setTypeParser(20, num);
    pg.types.setTypeParser(1700, num);
    const ssl = process.env.PGSSL === 'disable' || /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false };
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 8 });
    await pool.query(SCHEMA);
    return {
      kind: 'postgres',
      query: async (sql, p = []) => (await pool.query(sql, p)).rows,
      tx: async fn => {
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const r = await fn(async (sql, p = []) => (await c.query(sql, p)).rows);
          await c.query('COMMIT');
          return r;
        } catch (e) { try { await c.query('ROLLBACK'); } catch {} throw e; } finally { c.release(); }
      },
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR === 'memory' ? undefined : (process.env.PGLITE_DIR || './data/pgdata');
  const d = new PGlite(dir, { parsers: { 20: num, 1700: num } });
  await d.waitReady;
  await d.exec(SCHEMA);
  return {
    kind: 'pglite',
    query: async (sql, p = []) => (await d.query(sql, p)).rows,
    tx: fn => d.transaction(async t => fn(async (sql, p = []) => (await t.query(sql, p)).rows)),
    close: () => d.close(),
  };
}
