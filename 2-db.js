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
CREATE TABLE IF NOT EXISTS friendships (
  id BIGSERIAL PRIMARY KEY,
  requester_id BIGINT NOT NULL REFERENCES users(id),
  addressee_id BIGINT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair ON friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
CREATE INDEX IF NOT EXISTS friendships_addressee ON friendships (addressee_id, status);
CREATE TABLE IF NOT EXISTS dm_messages (
  id BIGSERIAL PRIMARY KEY,
  from_id BIGINT NOT NULL REFERENCES users(id),
  to_id BIGINT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS dm_pair ON dm_messages (from_id, to_id, id);
CREATE INDEX IF NOT EXISTS dm_inbox ON dm_messages (to_id, from_id, id);
CREATE TABLE IF NOT EXISTS dm_reads (
  user_id BIGINT NOT NULL REFERENCES users(id),
  peer_id BIGINT NOT NULL REFERENCES users(id),
  last_read_id BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, peer_id)
);
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS photo_w INT;
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS photo_h INT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS photo_w INT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS photo_h INT;
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS audio TEXT;
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS audio_mime TEXT;
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS audio_ms INT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS audio TEXT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS audio_mime TEXT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS audio_ms INT;
ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS edited_at BIGINT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS deleted_at BIGINT;
ALTER TABLE dm_messages ADD COLUMN IF NOT EXISTS edited_at BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_at BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_reason TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_by BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS push_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS streak_nudge_day TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS streak_seed_day TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pet_nudge TEXT;
-- One-off launch seed: study day 2026-12-05 starts the streak for every account
-- that studied that day, whether or not it reached the target. Guarded so it
-- applies once per account and never touches sessions or targets.
UPDATE users SET streak_seed_day = '2026-12-05'
 WHERE streak_seed_day IS NULL
   AND EXISTS (SELECT 1 FROM study_sessions s WHERE s.user_id = users.id AND s.day = '2026-12-05' AND s.deleted_at IS NULL);
CREATE TABLE IF NOT EXISTS push_subs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs (user_id);
CREATE TABLE IF NOT EXISTS study_nudges (
  user_id BIGINT PRIMARY KEY REFERENCES users(id),
  due_at BIGINT NOT NULL,
  stopped_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  due_at BIGINT NOT NULL,
  done_at BIGINT,
  deleted_at BIGINT,
  reminded_at BIGINT,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_user_due ON tasks (user_id, due_at);
CREATE TABLE IF NOT EXISTS quizzes (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  questions TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  deleted_at BIGINT
);
CREATE INDEX IF NOT EXISTS quizzes_user ON quizzes (user_id, created_at);
CREATE TABLE IF NOT EXISTS quiz_attempts (
  id BIGSERIAL PRIMARY KEY,
  quiz_id BIGINT NOT NULL REFERENCES quizzes(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  score INT NOT NULL,
  total INT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS quiz_attempts_quiz ON quiz_attempts (quiz_id, user_id);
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
