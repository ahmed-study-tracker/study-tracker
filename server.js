import express from 'express';
import ICONS from './icons.js';
import FONT from './font.js';
import { mountCalls } from './callroom.js';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createPush } from './push.js';
import { catalog, clothes, furniture, foods, lookOptions, defaultLook, FOOD_TARGET } from './catalog.js';
import { readNotesImage } from './vision.js';
import { dayKey, keyAdd, weekStartKey, weekEndKey, noonOf, split, nextBoundary, validTz, streakStats, streakTier, hourIn, energyOf, makeQuestions } from './logic.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);
const DEFAULT_TZ = 'Africa/Cairo';
const BLOCK = 'مينفعش، الدولارات اللي في الجلسة دي اتصرفت على حاجات اشتريتها. لو اتمسحت أو اتقلّت هيبقى رصيدك بالسالب. اجمع دولارات أكتر الأول.';

// A running timer counts as "studying now" for 16 hours at most (the daily target cap). After that, a forgotten timer stops showing as live.
const LIVE_MAX_MS = 16 * 3600000;
// The "get back to studying" nudge: 30 minutes after a session of at least
// five minutes stops, and only if no new session started in between.
const NUDGE_AFTER_MS = 30 * 60000;
const NUDGE_MIN_MS = 5 * 60000;
// It repeats every 30 minutes until a new session starts, and gives up after
// four hours so nobody gets nudged all night.
const NUDGE_MAX_MS = 4 * 3600000;
const isLive = (run, now) => !!run && now - run >= 0 && now - run < LIVE_MAX_MS;
let skew = 0;
export const clock = () => Date.now() + skew;
// Test hook only: lets tests move the clock forward. Ignored in production.
export const setSkew = ms => { if (!PROD) skew = ms; };

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => new HttpError(400, msg);

// ---------- state ----------
const emptyPet = () => ({ health: 100, strikes: 0, checked: '', foodSpent: 0, forfeited: 0, meals: [], resets: 0, lastReset: '' });
const newState = today => ({ run: null, subject: '', shop: { owned: [], spent: 0, paid: {} }, pet: { ...emptyPet(), checked: keyAdd(today, -1) }, equip: {}, look: { ...defaultLook }, target: 4, wtarget: 20 });

const clothById = id => clothes.find(c => c.id === id);
const itemById = id => furniture.find(c => c.id === id);
const foodById = id => foods.find(c => c.id === id);

async function dayMap(q, userId) {
  const rows = await q(`SELECT day, subject, SUM(end_ms - start_ms)::bigint AS ms FROM study_sessions WHERE user_id = $1 AND deleted_at IS NULL GROUP BY day, subject`, [userId]);
  const days = new Map();
  for (const r of rows) {
    const d = days.get(r.day) || { ms: 0, subjects: new Map() };
    d.ms += r.ms;
    d.subjects.set(r.subject || '', (d.subjects.get(r.subject || '') || 0) + r.ms);
    days.set(r.day, d);
  }
  return days;
}
function addLive(days, state, now, tz) {
  if (!state.run) return;
  for (const p of split(state.run, now, tz)) {
    const d = days.get(p.day) || { ms: 0, subjects: new Map() };
    d.ms += p.end - p.start;
    d.subjects.set(state.subject || '', (d.subjects.get(state.subject || '') || 0) + (p.end - p.start));
    days.set(p.day, d);
  }
}
const earnedOf = (days, upTo) => { let e = 0; for (const [k, d] of days) if (!upTo || k <= upTo) e += Math.floor(d.ms / 60000); return e; };
const totalSpent = s => s.shop.spent + s.pet.foodSpent + (s.pet.forfeited || 0);

// Day close: for every closed study day since the last check, apply the health and food rules.
// Death sets the money to zero as of the end of the day that killed the character.
function closeDays(state, today, days) {
  const pet = state.pet;
  const yest = keyAdd(today, -1);
  if (!pet.checked) { pet.checked = yest; return true; }
  if (pet.checked >= yest) return false;
  let wiped = false;
  let guard = 0;
  for (let d = keyAdd(pet.checked, 1); d <= yest && guard < 4000; d = keyAdd(d, 1), guard++) {
    const fed = pet.meals.filter(m => m[0] === d).reduce((a, m) => a + m[2], 0) >= FOOD_TARGET;
    if (fed) { pet.strikes = 0; pet.health = 100; }
    else if (pet.strikes === 0) { pet.strikes = 1; pet.health = 50; }
    else {
      wiped = true; pet.strikes = 0; pet.health = 100; pet.resets += 1; pet.lastReset = today;
      pet.forfeited = (pet.forfeited || 0) + Math.max(0, earnedOf(days, d) - totalSpent(state));
      state.shop.owned = []; state.shop.paid = {};
      state.equip = {};
    }
  }
  pet.checked = yest;
  const cut = keyAdd(today, -10);
  pet.meals = pet.meals.filter(m => m[0] >= cut);
  return true;
}

async function loadUser(q, userId, now) {
  const [u] = await q('SELECT id, username, display_name, tz, created_at, photo_v, is_admin, streak_seed_day FROM users WHERE id = $1', [userId]);
  if (!u) return null;
  const tz = validTz(u.tz) ? u.tz : DEFAULT_TZ;
  const today = dayKey(now, tz);
  const [row] = await q('SELECT data FROM user_state WHERE user_id = $1', [userId]);
  let state = row ? JSON.parse(row.data) : null;
  let dirty = false;
  if (!state) { state = newState(today); dirty = true; }
  const days = await dayMap(q, userId);
  addLive(days, state, now, tz);
  if (closeDays(state, today, days)) dirty = true;
  const streak = streakStats(days, today, state.target * 3600000, u.streak_seed_day);
  if (!(Number(state.streakBest) >= streak.best)) { state.streakBest = streak.best; dirty = true; }
  if (dirty) await q(`INSERT INTO user_state (user_id, data) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data`, [userId, JSON.stringify(state)]);
  return { q, user: u, tz, today, now, state, days, streak, id: userId };
}
const saveState = (ctx) => ctx.q(`UPDATE user_state SET data = $2 WHERE user_id = $1`, [ctx.id, JSON.stringify(ctx.state)]);

// ---------- view ----------
const ENV_LIST = (name, dflt) => new Set(String(process.env[name] ?? dflt).toLowerCase().split(',').map(x => x.trim()).filter(Boolean));
const ADMIN_ENV = ENV_LIST('ADMIN_USERNAMES', '');
const PROTECTED_ENV = ENV_LIST('PROTECTED_USERNAMES', 'ahmed');
// The owner is the one account that holds every admin power. Nobody else can change it.
const OWNER_ENV = ENV_LIST('OWNER_USERNAMES', 'ahmed');
const isOwnerName = n => OWNER_ENV.has(String(n ?? '').toLowerCase());

async function buildView(ctx, { mine }) {
  const { q, state, days, tz, today, now, user, streak } = ctx;
  const earned = earnedOf(days);
  const spentAll = totalSpent(state);
  const balance = Math.max(0, earned - spentAll);
  const dayList = [...days.entries()].filter(([, d]) => d.ms >= 1000).sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([day, d]) => ({
    day, ms: d.ms, subjects: [...d.subjects.entries()].filter(([, ms]) => ms > 0).map(([name, ms]) => ({ name, ms })).sort((a, b) => b.ms - a.ms),
  }));
  const wStart = weekStartKey(today);
  const wMap = new Map();
  for (const d of dayList) { const w = weekStartKey(d.day); (wMap.get(w) || wMap.set(w, []).get(w)).push(d); }
  const weeks = [...wMap.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([ws, ds]) => {
    const ms = ds.reduce((a, d) => a + d.ms, 0);
    return { start: ws, end: weekEndKey(ws), ms, pct: Math.floor(ms / (state.wtarget * 3600000) * 100), days: ds.slice().sort((a, b) => (a.day < b.day ? -1 : 1)) };
  });
  const subj = new Map();
  for (const d of days.values()) for (const [n, ms] of d.subjects) subj.set(n, (subj.get(n) || 0) + ms);
  const meals = state.pet.meals.filter(m => m[0] === today);
  const foodToday = meals.reduce((a, m) => a + m[2], 0);
  const nb = nextBoundary(now, tz);
  const tasks = mine ? (await q('SELECT id, title, due_at, done_at FROM tasks WHERE user_id = $1 AND deleted_at IS NULL ORDER BY (done_at IS NOT NULL), due_at', [user.id])).map(t => ({ id: Number(t.id), title: t.title, dueAt: Number(t.due_at), done: !!t.done_at })) : [];
  const view = {
    now, tz, today, nextBoundary: nb,
    user: { username: user.username, displayName: user.display_name, joined: user.created_at, photoV: Number(user.photo_v) || 0, admin: !!user.is_admin || ADMIN_ENV.has(String(user.username).toLowerCase()) || isOwnerName(user.username), owner: isOwnerName(user.username) },
    running: state.run ? { since: state.run, subject: state.subject } : null,
    todayMs: days.get(today)?.ms || 0,
    allMs: [...days.values()].reduce((a, d) => a + d.ms, 0),
    studiedDays: dayList.length,
    subjectsTotal: [...subj.entries()].map(([name, ms]) => ({ name, ms })).sort((a, b) => b.ms - a.ms),
    earned, balance,
    spent: { shop: state.shop.spent, food: state.pet.foodSpent, death: state.pet.forfeited || 0, total: spentAll },
    owned: state.shop.owned, paid: state.shop.paid, equip: state.equip, look: state.look,
    pet: { health: state.pet.health, strikes: state.pet.strikes, resets: state.pet.resets, lastReset: state.pet.lastReset, foodToday, fedToday: foodToday >= FOOD_TARGET },
    target: state.target, wtarget: state.wtarget, energy: energyOf(days, today, state.target * 3600000),
    streak: {
      current: streak.current, best: Math.max(streak.best, Number(state.streakBest) || 0),
      tier: streakTier(streak.current), todayReached: streak.todayReached, atRisk: streak.atRisk,
      targetHours: state.target,
    },
    tasks,
    week: { start: wStart, end: weekEndKey(wStart), ms: weeks.find(w => w.start === wStart)?.ms || 0 },
    days: dayList, weeks,
  };
  if (mine) {
    view.todaySessions = (await q(`SELECT id, start_ms, end_ms, subject, manual FROM study_sessions WHERE user_id = $1 AND day = $2 AND deleted_at IS NULL ORDER BY start_ms`, [ctx.id, today]))
      .map(r => ({ id: r.id, start: r.start_ms, end: r.end_ms, subject: r.subject, manual: r.manual }));
    view.manual = (await q(`SELECT id, day, start_ms, end_ms, subject FROM study_sessions WHERE user_id = $1 AND manual AND deleted_at IS NULL ORDER BY day DESC, id DESC LIMIT 300`, [ctx.id]))
      .map(r => ({ id: r.id, day: r.day, ms: r.end_ms - r.start_ms, subject: r.subject }));
  }
  return view;
}

// ---------- auth ----------
const hashToken = t => crypto.createHash('sha256').update(t).digest('hex');
function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`;
}
function checkPw(pw, stored) {
  const [, s, h] = String(stored).split('$');
  if (!s || !h) return false;
  const t = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64);
  const want = Buffer.from(h, 'hex');
  return want.length === t.length && crypto.timingSafeEqual(t, want);
}
const RC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRecoveryCode = () => { const c = Array.from(crypto.randomBytes(12), b => RC_ALPHABET[b % RC_ALPHABET.length]).join(''); return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`; };
const normRecovery = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const buckets = new Map();
function limit(key, max, windowMs) {
  const now = clock();
  const b = (buckets.get(key) || []).filter(t => now - t < windowMs);
  if (b.length >= max) { buckets.set(key, b); throw new HttpError(429, 'محاولات كتير. استنى شوية وجرب تاني.'); }
  b.push(now); buckets.set(key, b);
}
setInterval(() => { const n = clock(); for (const [k, v] of buckets) if (!v.some(t => n - t < 3600000)) buckets.delete(k); }, 600000).unref();

function readCookie(req, name) {
  const c = req.headers.cookie || '';
  for (const p of c.split(';')) { const [k, ...v] = p.trim().split('='); if (k === name) return decodeURIComponent(v.join('=')); }
  return null;
}

export async function createApp(db) {
  const app = express();
  // The free Neon plan bills compute time, and each sweep below is a database query
  // running every minute. Outside the hours a reminder can actually go out, the timer
  // skips the query entirely so the database can sleep instead of being woken all day.
  // The sweeps keep their own rules; this only decides when they are allowed to run.
  const ALERT_HOURS = new Set([11, 12, 13, 18, 19, 20, 23, 0, 1, 2, 3, 4]);
  const inAlertWindow = now => ALERT_HOURS.has(hourIn(now, DEFAULT_TZ));
  const push = createPush({ query: (sql, params) => db.query(sql, params) });
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(express.json({ limit: '5mb' }));
  // The free plan sleeps when idle, so any request also checks for nudges that
  // came due while the server was asleep.
  // Nudges are swept by the timer above; the free plan's sleep means a due
  // nudge goes out within a minute of the service next waking.
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ error: 'نوع الطلب غلط.' });
    next();
  });

  const wrap = fn => (req, res, next) => fn(req, res).catch(next);

  async function authUser(req) {
    const tok = readCookie(req, 'sid');
    if (!tok) return null;
    const [r] = await db.query('SELECT t.user_id, u.blocked_at FROM auth_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND t.expires_at > $2', [hashToken(tok), clock()]);
    if (!r) return null;
    if (r.blocked_at) throw new HttpError(403, 'حسابك موقوف. كلم إدارة التطبيق.');
    return r.user_id;
  }
  const isAdminRow = u => !!u && (u.is_admin === true || ADMIN_ENV.has(String(u.username).toLowerCase()) || isOwnerName(u.username));
  const isProtected = u => !!u && PROTECTED_ENV.has(String(u.username).toLowerCase());
  async function needAdmin(req) {
    const uid = await needUser(req);
    const [u] = await db.query('SELECT username, is_admin FROM users WHERE id = $1', [uid]);
    if (!isAdminRow(u)) throw new HttpError(403, 'الصفحة دي للإدارة بس.');
    return uid;
  }
  // Admins (appointed by an admin or the owner) can manage any account, but nobody
  // can touch the owner: every admin endpoint refuses the owner as a target.
  async function needOwner(req) {
    const uid = await needUser(req);
    const [u] = await db.query('SELECT username FROM users WHERE id = $1', [uid]);
    if (!u || !isOwnerName(u.username)) throw new HttpError(403, 'الصلاحيات دي لصاحب التطبيق بس.');
    return uid;
  }
  function setSession(req, res, token, maxAgeMs) {
    const secure = PROD || req.secure;
    res.setHeader('Set-Cookie', `sid=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure ? '; Secure' : ''}`);
  }
  async function startSession(req, res, userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const ttl = 60 * 24 * 3600000;
    await db.query('INSERT INTO auth_tokens (token_hash, user_id, created_at, expires_at) VALUES ($1,$2,$3,$4)', [hashToken(token), userId, clock(), clock() + ttl]);
    await db.query('DELETE FROM auth_tokens WHERE expires_at < $1', [clock()]);
    setSession(req, res, token, ttl);
  }

  const cleanName = s => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 30);
  const cleanSubject = s => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);

  app.post('/api/register', wrap(async (req, res) => {
    limit(`reg:${req.ip}`, Number(process.env.REGISTER_LIMIT_PER_HOUR || 10), 3600000);
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const displayName = cleanName(req.body.displayName) || username;
    if (!/^[a-z0-9_]{3,20}$/.test(username)) throw bad('اسم المستخدم حروف إنجليزي صغيرة وأرقام و _ بس، من ٣ لـ٢٠ حرف.');
    if (password.length < 8 || password.length > 200) throw bad('الباسورد لازم ٨ حروف على الأقل.');
    const tz = validTz(req.body.tz) ? req.body.tz : DEFAULT_TZ;
    const now = clock();
    let id;
    const recoveryCode = newRecoveryCode();
    try {
      id = await db.tx(async q => {
        const [u] = await q('INSERT INTO users (username, display_name, pw_hash, tz, created_at, recovery_hash) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [username, displayName, hashPw(password), tz, now, hashPw(normRecovery(recoveryCode))]);
        await q('INSERT INTO user_state (user_id, data) VALUES ($1,$2)', [u.id, JSON.stringify(newState(dayKey(now, tz)))]);
        return u.id;
      });
    } catch (e) {
      if (String(e.message).includes('unique') || e.code === '23505') throw new HttpError(409, 'اسم المستخدم ده واخده حد. جرب اسم تاني.');
      throw e;
    }
    await startSession(req, res, id);
    res.json({ ok: true, recoveryCode });
  }));

  // Password recovery with the one-time recovery code shown at sign-up (no email service needed).
  app.post('/api/recover', wrap(async (req, res) => {
    const username = String(req.body.username || '').trim().toLowerCase();
    limit(`recover:${req.ip}`, 10, 3600000);
    limit(`recover-user:${username}`, 5, 3600000);
    const np = String(req.body.newPassword || '');
    if (np.length < 8 || np.length > 200) throw bad('الباسورد الجديد لازم ٨ حروف على الأقل.');
    const [u] = await db.query('SELECT id, recovery_hash FROM users WHERE username = $1', [username]);
    const ok = u && u.recovery_hash ? checkPw(normRecovery(req.body.code), u.recovery_hash) : (checkPw('x', 'scrypt$00$00'), false);
    if (!ok) throw new HttpError(401, 'اسم المستخدم أو كود الاسترجاع غلط.');
    const fresh = newRecoveryCode();
    await db.tx(async q => {
      await q('UPDATE users SET pw_hash = $2, recovery_hash = $3 WHERE id = $1', [u.id, hashPw(np), hashPw(normRecovery(fresh))]);
      await q('DELETE FROM auth_tokens WHERE user_id = $1', [u.id]);
    });
    await startSession(req, res, u.id);
    res.json({ ok: true, recoveryCode: fresh });
  }));
  app.post('/api/account/recovery-code', wrap(async (req, res) => {
    const uid = await authUser(req);
    if (!uid) throw new HttpError(401, 'لازم تسجل دخول.');
    limit(`rc:${uid}`, 8, 15 * 60000);
    const [u] = await db.query('SELECT pw_hash FROM users WHERE id = $1', [uid]);
    if (!checkPw(String(req.body.password || ''), u.pw_hash)) throw new HttpError(401, 'الباسورد غلط.');
    const code = newRecoveryCode();
    await db.query('UPDATE users SET recovery_hash = $2 WHERE id = $1', [uid, hashPw(normRecovery(code))]);
    res.json({ recoveryCode: code });
  }));

  app.post('/api/login', wrap(async (req, res) => {
    const username = String(req.body.username || '').trim().toLowerCase();
    limit(`login:${req.ip}:${username}`, 8, 15 * 60000);
    const [u] = await db.query('SELECT id, pw_hash, blocked_at FROM users WHERE username = $1', [username]);
    const ok = u ? checkPw(String(req.body.password || ''), u.pw_hash) : (checkPw('x', 'scrypt$00$00'), false);
    if (!ok) throw new HttpError(401, 'اسم المستخدم أو الباسورد غلط.');
    if (u.blocked_at) throw new HttpError(403, 'حسابك موقوف. كلم إدارة التطبيق.');
    await startSession(req, res, u.id);
    res.json({ ok: true });
  }));

  app.post('/api/logout', wrap(async (req, res) => {
    const tok = readCookie(req, 'sid');
    if (tok) await db.query('DELETE FROM auth_tokens WHERE token_hash = $1', [hashToken(tok)]);
    setSession(req, res, '', 0);
    res.json({ ok: true });
  }));

  app.get('/api/catalog', (req, res) => { res.setHeader('Cache-Control', 'public, max-age=300'); res.json(catalog); });

  // Run fn inside a transaction holding a per-user lock; returns the fresh view.
  const mutate = fn => wrap(async (req, res) => {
    const uid = await authUser(req);
    if (!uid) throw new HttpError(401, 'لازم تسجل دخول.');
    const out = await db.tx(async q => {
      await q('SELECT pg_advisory_xact_lock($1)', [uid]);
      const ctx = await loadUser(q, uid, clock());
      const extra = await fn(ctx, req.body || {}, req);
      await saveState(ctx);
      const fresh = await loadUser(q, uid, ctx.now);
      return { view: await buildView(fresh, { mine: true }), ...(extra || {}) };
    });
    res.json(out);
  });

  // Liveness only: this must never touch the database. The free Neon plan counts
  // every wake-up as compute time, and a keepalive ping that queries Postgres kept
  // the database awake around the clock. A static reply still proves the web
  // process is up, which is all the keepalive and uptime checks need.
  app.get('/api/health', (req, res) => { res.json({ ok: true }); });
  app.get('/api/me', wrap(async (req, res) => {
    const uid = await authUser(req);
    if (!uid) return res.status(401).json({ error: 'مش مسجل دخول.' });
    const view = await db.tx(async q => {
      await q('SELECT pg_advisory_xact_lock($1)', [uid]);
      return buildView(await loadUser(q, uid, clock()), { mine: true });
    });
    res.json({ view });
  }));

  // ----- study timer -----
  app.post('/api/timer/start', mutate(async (ctx, b) => {
    if (ctx.state.run) throw bad('العداد شغال أصلا.');
    ctx.state.run = ctx.now;
    ctx.state.subject = cleanSubject(b.subject);
    await ctx.q('DELETE FROM study_nudges WHERE user_id = $1', [ctx.id]);
  }));
  app.post('/api/timer/stop', mutate(async ctx => {
    if (!ctx.state.run) throw bad('العداد واقف.');
    const runStart = ctx.state.run;
    for (const p of split(ctx.state.run, ctx.now, ctx.tz)) {
      await ctx.q(`INSERT INTO study_sessions (user_id, day, start_ms, end_ms, subject, manual) VALUES ($1,$2,$3,$4,$5,FALSE)`, [ctx.id, p.day, p.start, p.end, ctx.state.subject || '']);
    }
    // A nudge 30 minutes after a real session stops. Starting another session
    // deletes it, so it never fires for someone already back at it.
    const was = ctx.now - runStart;
    ctx.state.run = null;
    if (was >= NUDGE_MIN_MS) {
      await ctx.q('INSERT INTO study_nudges (user_id, due_at, stopped_at) VALUES ($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET due_at = $2, stopped_at = $3', [ctx.id, ctx.now + NUDGE_AFTER_MS, ctx.now]);
    } else {
      await ctx.q('DELETE FROM study_nudges WHERE user_id = $1', [ctx.id]);
    }
  }));

  // ----- manual sessions -----
  const parseMins = b => {
    const mins = Math.floor(Number(b.hours || 0)) * 60 + Math.floor(Number(b.minutes || 0));
    if (!Number.isFinite(mins) || mins < 1 || mins > 24 * 60) throw bad('اكتب مدة صح (من دقيقة لـ ٢٤ ساعة).');
    return mins;
  };
  app.post('/api/manual', mutate(async (ctx, b) => {
    const mins = parseMins(b);
    const off = Math.floor(Number(b.dayOffset || 0));
    if (!(off >= 0 && off <= 6)) throw bad('اليوم لازم يكون من النهارده لحد ٦ أيام فاتت.');
    const key = keyAdd(ctx.today, -off);
    const noon = noonOf(key, ctx.tz);
    await ctx.q(`INSERT INTO study_sessions (user_id, day, start_ms, end_ms, subject, manual) VALUES ($1,$2,$3,$4,$5,TRUE)`, [ctx.id, key, noon, noon + mins * 60000, cleanSubject(b.subject)]);
    return { message: `اتسجلت: ${mins} دقيقة يوم ${key}.` };
  }));
  async function manualRow(ctx, id) {
    const [r] = await ctx.q(`SELECT id, day, start_ms, end_ms FROM study_sessions WHERE id = $1 AND user_id = $2 AND manual AND deleted_at IS NULL`, [Number(id), ctx.id]);
    if (!r) throw new HttpError(404, 'الجلسة دي مش موجودة.');
    return r;
  }
  app.post('/api/manual/:id/edit', mutate(async (ctx, b, req) => {
    const r = await manualRow(ctx, req.params.id);
    const mins = parseMins(b);
    const after = new Map([...ctx.days].map(([k, v]) => [k, { ms: v.ms }]));
    after.get(r.day).ms += mins * 60000 - (r.end_ms - r.start_ms);
    if (earnedOf(after) < totalSpent(ctx.state)) throw bad(BLOCK);
    await ctx.q(`UPDATE study_sessions SET end_ms = start_ms + $2, subject = $3 WHERE id = $1`, [r.id, mins * 60000, cleanSubject(b.subject)]);
    return { message: `اتعدلت: ${mins} دقيقة يوم ${r.day}.` };
  }));
  // "Delete" keeps the row (deleted_at) so the study record is never lost.
  app.post('/api/manual/:id/delete', mutate(async (ctx, b, req) => {
    const r = await manualRow(ctx, req.params.id);
    const after = new Map([...ctx.days].map(([k, v]) => [k, { ms: v.ms }]));
    after.get(r.day).ms -= r.end_ms - r.start_ms;
    if (earnedOf(after) < totalSpent(ctx.state)) throw bad(BLOCK);
    await ctx.q(`UPDATE study_sessions SET deleted_at = $2 WHERE id = $1`, [r.id, ctx.now]);
    return { message: 'اتمسحت الجلسة.' };
  }));

  // ----- shop, food, look, targets -----
  const balanceOf = ctx => Math.max(0, earnedOf(ctx.days) - totalSpent(ctx.state));
  app.post('/api/buy', mutate(async (ctx, b) => {
    const it = itemById(b.id) || clothById(b.id);
    if (!it) throw bad('الحاجة دي مش موجودة.');
    if (ctx.state.shop.owned.includes(it.id)) throw bad('اشتريتها قبل كده.');
    if (balanceOf(ctx) < it.price) throw bad('رصيدك مش كفاية.');
    ctx.state.shop.owned.push(it.id);
    ctx.state.shop.spent += it.price;
    ctx.state.shop.paid[it.id] = it.price;
  }));
  app.post('/api/equip', mutate(async (ctx, b) => {
    const c = clothById(b.id);
    if (!c || !ctx.state.shop.owned.includes(c.id)) throw bad('لازم تشتريها الأول.');
    if (ctx.state.equip[c.slot] === c.id) delete ctx.state.equip[c.slot]; else ctx.state.equip[c.slot] = c.id;
  }));
  app.post('/api/feed', mutate(async (ctx, b) => {
    const f = foodById(b.id);
    if (!f) throw bad('الأكلة دي مش موجودة.');
    const pet = ctx.state.pet;
    const today = pet.meals.filter(m => m[0] === ctx.today).reduce((a, m) => a + m[2], 0);
    if (today >= FOOD_TARGET) throw bad('الشخصية شبعانة النهارده.');
    if (balanceOf(ctx) < f.price) throw bad('رصيدك مش كفاية.');
    pet.meals.push([ctx.today, f.id, f.price]);
    pet.foodSpent += f.price;
    if (today + f.price >= FOOD_TARGET) { pet.health = 100; pet.strikes = 0; }
  }));
  app.post('/api/look', mutate(async (ctx, b) => {
    const l = { ...ctx.state.look };
    for (const k of ['skin', 'hairStyle', 'hairColor', 'beard', 'build']) {
      if (b.look?.[k] !== undefined) { if (!lookOptions[k].some(o => o.value === b.look[k])) throw bad('اختيار غلط.'); l[k] = b.look[k]; }
    }
    if (b.look?.glasses !== undefined) l.glasses = !!b.look.glasses;
    ctx.state.look = l;
  }));
  app.post('/api/targets', mutate(async (ctx, b) => {
    if (b.target !== undefined) { const t = Number(b.target); if (!(t >= 0.5 && t <= 16 && (t * 2) % 1 === 0)) throw bad('هدف اليوم من نص ساعة لـ١٦ ساعة.'); ctx.state.target = t; }
    if (b.wtarget !== undefined) { const t = Number(b.wtarget); if (!(Number.isInteger(t) && t >= 1 && t <= 100)) throw bad('هدف الأسبوع من ساعة لـ١٠٠ ساعة.'); ctx.state.wtarget = t; }
  }));

  // ----- account -----
  app.post('/api/account', mutate(async (ctx, b) => {
    const name = cleanName(b.displayName);
    if (!name) throw bad('اكتب اسم.');
    await ctx.q('UPDATE users SET display_name = $2 WHERE id = $1', [ctx.id, name]);
    return { message: 'اتغير الاسم.' };
  }));
  const MSG_PHOTO_MAX_B64 = 400000; // about 300 KB on disk; the browser sends about 60-150 KB
  const dim = v => { const n = Math.round(Number(v)); return n >= 20 && n <= 6000 ? n : null; };
  function readMsgPhoto(b) {
    if (!b || b.photo === undefined || b.photo === null || b.photo === '') return null;
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.photo));
    if (!m) throw bad('الملف ده مش صورة. اختار صورة JPG أو PNG.');
    if (m[1].length > MSG_PHOTO_MAX_B64) throw bad('الصورة كبيرة أوي. اختار صورة أصغر.');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw bad('الملف ده مش صورة صالحة.');
    return { b64: m[1], w: dim(b.w), h: dim(b.h) };
  }
  const VOICE_MAX_B64 = 2500000; // about 1.8 MB, roughly two minutes of opus
  // iPhone Safari records audio/mp4 (AAC). Android and desktop Chrome record webm.
  // We trust the bytes, not the label the browser puts on them: some Safari builds
  // claim a type they do not actually produce, and that used to leave notes that
  // nobody could play. Everything is stored with the type the bytes really are.
  const sniffAudio = buf => {
    if (!buf || buf.length < 12) return null;
    const at = (o, n) => buf.slice(o, o + n).toString('latin1');
    if (at(4, 4) === 'ftyp') return 'audio/mp4';
    if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio/webm';
    if (at(0, 4) === 'OggS') return 'audio/ogg';
    if (at(0, 3) === 'ID3') return 'audio/mpeg';
    if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'audio/mpeg';
    if (at(0, 4) === 'RIFF' && at(8, 4) === 'WAVE') return 'audio/wav';
    return null;
  };
  function readMsgAudio(b) {
    if (!b || b.audio === undefined || b.audio === null || b.audio === '') return null;
    const m = /^data:([a-z0-9.+\/-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/i.exec(String(b.audio));
    if (!m) throw bad('التسجيل ده مش صوت. جرب تسجل تاني.');
    if (m[2].length > VOICE_MAX_B64) throw bad('التسجيل طويل أوي. خليه دقيقتين بالكتير.');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length < 200) throw bad('التسجيل قصير أوي، جرب تسجل تاني.');
    const mime = sniffAudio(buf);
    if (!mime) throw bad('ملف الصوت ده مش سليم. جرب تسجل تاني.');
    const ms = Math.max(0, Math.min(180000, Math.round(Number(b.ms) || 0)));
    return { b64: m[2], mime, ms };
  }
  const PHOTO_MAX_B64 = 150000; // about 110 KB; the browser sends about 20 KB
  app.post('/api/account/photo', mutate(async (ctx, b) => {
    limit(`photo:${ctx.id}`, 20, 3600000);
    if (b.photo === null || b.photo === '') {
      await ctx.q("UPDATE users SET photo = NULL, photo_v = 0 WHERE id = $1", [ctx.id]);
      return { message: 'اتشالت الصورة.' };
    }
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.photo || ''));
    if (!m) throw bad('الصورة لازم تكون صورة عادية (JPG أو PNG).');
    if (m[1].length > PHOTO_MAX_B64) throw bad('الصورة كبيرة أوي. اختار صورة أصغر.');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw bad('الملف ده مش صورة صالحة.');
    await ctx.q('UPDATE users SET photo = $2, photo_v = $3 WHERE id = $1', [ctx.id, m[1], Date.now()]);
    return { message: 'اتحفظت الصورة.' };
  }));
  app.get('/api/photo/:username', wrap(async (req, res) => {
    const [u] = await db.query('SELECT photo FROM users WHERE username = $1', [String(req.params.username).toLowerCase()]);
    if (!u || !u.photo) throw new HttpError(404, 'مفيش صورة.');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(u.photo, 'base64'));
  }));
  app.post('/api/account/password', wrap(async (req, res) => {
    const uid = await authUser(req);
    if (!uid) throw new HttpError(401, 'لازم تسجل دخول.');
    limit(`pw:${uid}`, 8, 15 * 60000);
    const [u] = await db.query('SELECT pw_hash FROM users WHERE id = $1', [uid]);
    if (!checkPw(String(req.body.oldPassword || ''), u.pw_hash)) throw new HttpError(401, 'الباسورد القديم غلط.');
    const np = String(req.body.newPassword || '');
    if (np.length < 8 || np.length > 200) throw bad('الباسورد الجديد لازم ٨ حروف على الأقل.');
    const keep = hashToken(readCookie(req, 'sid') || '');
    await db.tx(async q => {
      await q('UPDATE users SET pw_hash = $2 WHERE id = $1', [uid, hashPw(np)]);
      await q('DELETE FROM auth_tokens WHERE user_id = $1 AND token_hash <> $2', [uid, keep]);
    });
    res.json({ ok: true });
  }));

  // ----- backup / import (same format as the old single page) -----
  async function exportData(ctx) {
    const rows = await ctx.q(`SELECT day, start_ms, end_ms, subject, manual FROM study_sessions WHERE user_id = $1 AND deleted_at IS NULL ORDER BY start_ms`, [ctx.id]);
    const sessions = {}, log = {};
    for (const r of rows) {
      (sessions[r.day] ||= []).push([r.start_ms, r.end_ms, r.subject, r.manual ? true : undefined]);
      log[r.day] = (log[r.day] || 0) + (r.end_ms - r.start_ms) / 1000;
    }
    const s = ctx.state;
    return { app: 'study-timer-backup', v: 1, savedAt: new Date().toISOString(), log, sessions, shop: s.shop, pet: s.pet, equip: s.equip, look: s.look, target: s.target, wtarget: s.wtarget, subject: s.subject };
  }
  app.get('/api/export', wrap(async (req, res) => {
    const uid = await authUser(req);
    if (!uid) throw new HttpError(401, 'لازم تسجل دخول.');
    const data = await db.tx(async q => { await q('SELECT pg_advisory_xact_lock($1)', [uid]); return exportData(await loadUser(q, uid, clock())); });
    res.setHeader('Content-Disposition', 'attachment; filename="study-backup.json"');
    res.json(data);
  }));
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const okNum = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  app.post('/api/import', mutate(async (ctx, b) => {
    const d = b.backup;
    const ok = isObj(d) && d.app === 'study-timer-backup' && d.v === 1 && isObj(d.log) && Object.values(d.log).every(okNum) && isObj(d.sessions)
      && Object.entries(d.sessions).every(([k, l]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && Array.isArray(l) && l.every(x => Array.isArray(x) && okNum(x[0]) && okNum(x[1]) && x[1] >= x[0]))
      && isObj(d.shop) && Array.isArray(d.shop.owned) && okNum(d.shop.spent) && isObj(d.equip) && isObj(d.look) && okNum(d.target) && okNum(d.wtarget);
    if (!ok) throw bad('النص ده مش نسخة احتياطية صح أو ناقصه حتة.');
    // Keep a copy of everything that is about to be replaced. Nothing is ever lost.
    await ctx.q('INSERT INTO backups (user_id, created_at, reason, data) VALUES ($1,$2,$3,$4)', [ctx.id, ctx.now, 'before-import', JSON.stringify(await exportData(ctx))]);
    await ctx.q('UPDATE study_sessions SET deleted_at = $2 WHERE user_id = $1 AND deleted_at IS NULL', [ctx.id, ctx.now]);
    const ins = (day, s, e, subj, manual) => ctx.q(`INSERT INTO study_sessions (user_id, day, start_ms, end_ms, subject, manual) VALUES ($1,$2,$3,$4,$5,$6)`, [ctx.id, day, Math.round(s), Math.round(e), cleanSubject(subj), !!manual]);
    for (const [day, list] of Object.entries(d.sessions)) {
      let sum = 0;
      for (const x of list) { await ins(day, x[0], x[1], x[2], x[3]); sum += x[1] - x[0]; }
      const extra = (d.log[day] || 0) * 1000 - sum;
      if (extra >= 1000) { const n = noonOf(day, ctx.tz); await ins(day, n, n + extra, '', true); }
    }
    for (const [day, secs] of Object.entries(d.log)) {
      if (!d.sessions[day] && /^\d{4}-\d{2}-\d{2}$/.test(day) && secs >= 1) { const n = noonOf(day, ctx.tz); await ins(day, n, n + secs * 1000, '', true); }
    }
    const owned = d.shop.owned.filter(id => itemById(id) || clothById(id));
    const paid = {};
    if (isObj(d.shop.paid)) for (const id of owned) if (okNum(d.shop.paid[id])) paid[id] = d.shop.paid[id];
    const s = ctx.state;
    s.shop = { owned, spent: d.shop.spent, paid };
    const p = isObj(d.pet) && Array.isArray(d.pet.meals) && okNum(d.pet.health) && okNum(d.pet.foodSpent) ? d.pet : null;
    s.pet = p ? { ...emptyPet(), health: Math.min(100, p.health), strikes: p.strikes === 1 ? 1 : 0, foodSpent: p.foodSpent, forfeited: okNum(p.forfeited) ? p.forfeited : 0, meals: p.meals.filter(m => Array.isArray(m) && foodById(m[1]) && okNum(m[2])).map(m => [String(m[0]), m[1], m[2]]), resets: okNum(p.resets) ? p.resets : 0, lastReset: String(p.lastReset || '') } : emptyPet();
    s.pet.checked = keyAdd(ctx.today, -1);
    s.equip = Object.fromEntries(Object.entries(d.equip).filter(([slot, id]) => owned.includes(id) && clothById(id)?.slot === slot));
    const look = { ...defaultLook };
    for (const k of ['skin', 'hairStyle', 'hairColor', 'beard', 'build']) if (lookOptions[k].some(o => o.value === d.look[k])) look[k] = d.look[k];
    look.glasses = !!d.look.glasses;
    s.look = look;
    s.target = Math.min(16, Math.max(0.5, Math.round(d.target * 2) / 2)); s.wtarget = Math.min(100, Math.max(1, Math.round(d.wtarget)));
    s.run = null;
    return { message: 'اترجعت البيانات من النسخة الاحتياطية.' };
  }));

  // ----- public people and profiles (open to anyone, no login needed) -----
  // Search only: there is no endpoint that lists everyone. Needs a login and 2+ characters, 10 results at most.
  app.get('/api/search', wrap(async (req, res) => {
    const viewer = await authUser(req);
    if (!viewer) throw new HttpError(401, 'سجّل دخول عشان تدوّر على ناس.');
    limit(`search:${viewer}`, 60, 60000);
    const qs = String(req.query.q || '').trim().toLowerCase().slice(0, 40).replace(/[%_\\]/g, '');
    const now = clock();
    if (qs.length < 2) return res.json({ results: [], now, short: true });
    const frs = await db.query('SELECT requester_id, addressee_id, status FROM friendships WHERE requester_id = $1 OR addressee_id = $1', [viewer]);
    const rows = await db.query(`
      SELECT u.id, u.username, u.display_name, u.photo_v, s.data
      FROM users u JOIN user_state s ON s.user_id = u.id
      WHERE lower(u.username) LIKE '%' || $1 || '%' OR lower(u.display_name) LIKE '%' || $1 || '%'
      ORDER BY (lower(u.username) = $1) DESC, (lower(u.display_name) = $1) DESC, (lower(u.username) LIKE $1 || '%') DESC, u.username ASC LIMIT 10`, [qs]);
    res.json({ now, results: rows.map(r => { const st = JSON.parse(r.data); const live = isLive(st.run, now); return { username: r.username, displayName: r.display_name, photoV: Number(r.photo_v) || 0, look: st.look, equip: st.equip, friend: viewer === r.id ? 'self' : friendState(frs.find(f => f.requester_id === r.id || f.addressee_id === r.id), viewer), running: live, since: live ? st.run : null, subject: live ? (st.subject || '') : '' }; }) });
  }));
  app.get('/api/profile/:username', wrap(async (req, res) => {
    const [u] = await db.query('SELECT id FROM users WHERE username = $1', [String(req.params.username).toLowerCase()]);
    if (!u) throw new HttpError(404, 'مفيش حد بالاسم ده.');
    const viewer = await authUser(req);
    const view = await db.tx(async q => { await q('SELECT pg_advisory_xact_lock($1)', [u.id]); return buildView(await loadUser(q, u.id, clock()), { mine: false }); });
    if (view.running && !isLive(view.running.since, view.now)) view.running = null;
    view.isMe = viewer === u.id;
    view.friend = !viewer ? null : viewer === u.id ? 'self' : friendState(await friendRow(viewer, u.id), viewer);
    res.json({ view });
  }));


  // ----- study groups -----
  const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const newCode = () => Array.from(crypto.randomBytes(8), b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  const cleanText = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
  const needUser = async req => { const uid = await authUser(req); if (!uid) throw new HttpError(401, 'لازم تسجل دخول.'); return uid; };
  async function membership(q, gid, uid) {
    const id = Number(gid);
    if (!Number.isInteger(id)) throw new HttpError(404, 'الجروب ده مش موجود.');
    const [g] = await q('SELECT g.id, g.name, g.description, g.code, g.owner_id, g.created_at FROM groups g JOIN group_members m ON m.group_id = g.id WHERE g.id = $1 AND m.user_id = $2', [id, uid]);
    if (!g) throw new HttpError(404, 'الجروب ده مش موجود أو انت مش عضو فيه.');
    return g;
  }
  // Live status and study hours for every member (read only, no side effects).
  async function memberStatus(q, gid) {
    const now = clock();
    const rows = await q('SELECT u.id, u.username, u.display_name, u.photo_v, u.tz, s.data FROM group_members m JOIN users u ON u.id = m.user_id JOIN user_state s ON s.user_id = u.id WHERE m.group_id = $1 ORDER BY m.joined_at', [gid]);
    const ids = rows.map(r => r.id);
    const lows = rows.map(r => weekStartKey(dayKey(now, validTz(r.tz) ? r.tz : DEFAULT_TZ))).sort();
    const sums = await q('SELECT user_id, day, SUM(end_ms - start_ms)::bigint AS ms FROM study_sessions WHERE user_id = ANY($1) AND day >= $2 AND deleted_at IS NULL GROUP BY user_id, day', [ids, lows[0] || '0000']);
    return rows.map(r => {
      const tz = validTz(r.tz) ? r.tz : DEFAULT_TZ;
      const st = JSON.parse(r.data);
      const today = dayKey(now, tz), ws = weekStartKey(today);
      const mine = new Map(sums.filter(x => x.user_id === r.id).map(x => [x.day, x.ms]));
      if (st.run) for (const p of split(st.run, now, tz)) mine.set(p.day, (mine.get(p.day) || 0) + p.end - p.start);
      let week = 0; for (const [k, ms] of mine) if (k >= ws) week += ms;
      return { userId: r.id, username: r.username, displayName: r.display_name, photoV: Number(r.photo_v) || 0, studying: isLive(st.run, now), subject: isLive(st.run, now) ? st.subject : '', since: isLive(st.run, now) ? st.run : null, todayMs: mine.get(today) || 0, weekMs: week, look: st.look, equip: st.equip };
    });
  }
  const msgOut = (r, uid, ownerId) => ({ id: r.id, userId: r.user_id, username: r.username, displayName: r.display_name, photoV: Number(r.photo_v) || 0, at: r.created_at, editedAt: Number(r.edited_at) || 0, deleted: !!r.deleted_at, body: r.deleted_at ? '' : r.body, photo: !!r.has_photo && !r.deleted_at, w: r.photo_w || 0, h: r.photo_h || 0, audio: !!r.has_audio && !r.deleted_at, ms: r.audio_ms || 0, mine: r.user_id === uid });
  const MSG_SQL = 'SELECT m.id, m.user_id, m.body, m.created_at, m.edited_at, m.deleted_at, m.photo_w, m.photo_h, m.photo IS NOT NULL AS has_photo, m.audio_ms, m.audio IS NOT NULL AS has_audio, u.username, u.display_name, u.photo_v FROM group_messages m JOIN users u ON u.id = m.user_id';

  app.get('/api/groups', wrap(async (req, res) => {
    const uid = await needUser(req);
    const rows = await db.query('SELECT g.id, g.name, g.description, g.owner_id, (SELECT COUNT(*) FROM group_members x WHERE x.group_id = g.id)::int AS members FROM groups g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = $1 ORDER BY g.created_at DESC', [uid]);
    const out = [];
    for (const g of rows) { const st = await memberStatus(db.query, g.id); out.push({ id: g.id, name: g.name, description: g.description, members: g.members, studyingNow: st.filter(s => s.studying).length, mine: g.owner_id === uid }); }
    res.json({ groups: out });
  }));
  app.post('/api/groups', wrap(async (req, res) => {
    const uid = await needUser(req);
    limit(`mkgroup:${uid}`, 10, 3600000);
    const name = cleanName(req.body.name);
    if (name.length < 2) throw bad('اكتب اسم للجروب.');
    const description = cleanText(req.body.description, 200);
    const gid = await db.tx(async q => {
      const [{ n }] = await q('SELECT COUNT(*)::int AS n FROM groups WHERE owner_id = $1', [uid]);
      if (n >= 10) throw bad('وصلت أقصى عدد جروبات تعملها (١٠).');
      for (let i = 0; i < 5; i++) {
        try {
          const [g] = await q('INSERT INTO groups (name, description, code, owner_id, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING id', [name, description, newCode(), uid, clock()]);
          await q('INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1,$2,$3)', [g.id, uid, clock()]);
          return g.id;
        } catch (e) { if (!(e.code === '23505' || String(e.message).includes('unique'))) throw e; }
      }
      throw new Error('code collision');
    });
    res.json({ id: gid });
  }));
  app.get('/api/groups/preview/:code', wrap(async (req, res) => {
    const uid = await needUser(req);
    limit(`preview:${uid}`, 60, 600000);
    const [g] = await db.query('SELECT g.id, g.name, g.description, (SELECT COUNT(*) FROM group_members x WHERE x.group_id = g.id)::int AS members FROM groups g WHERE g.code = $1', [String(req.params.code).toUpperCase()]);
    if (!g) throw new HttpError(404, 'كود الجروب غلط.');
    const [m] = await db.query('SELECT 1 AS x FROM group_members WHERE group_id = $1 AND user_id = $2', [g.id, uid]);
    res.json({ name: g.name, description: g.description, members: g.members, already: !!m, id: g.id });
  }));
  app.post('/api/groups/join', wrap(async (req, res) => {
    const uid = await needUser(req);
    limit(`join:${uid}`, 20, 600000);
    const code = String(req.body.code || '').trim().toUpperCase();
    const id = await db.tx(async q => {
      const [g] = await q('SELECT id FROM groups WHERE code = $1', [code]);
      if (!g) throw new HttpError(404, 'كود الجروب غلط.');
      await q('SELECT pg_advisory_xact_lock($1)', [-g.id]);
      const [have] = await q('SELECT 1 AS x FROM group_members WHERE group_id = $1 AND user_id = $2', [g.id, uid]);
      if (have) return g.id;
      const [{ n }] = await q('SELECT COUNT(*)::int AS n FROM group_members WHERE group_id = $1', [g.id]);
      if (n >= 50) throw bad('الجروب ده اتملى (٥٠ عضو).');
      const [{ mine }] = await q('SELECT COUNT(*)::int AS mine FROM group_members WHERE user_id = $1', [uid]);
      if (mine >= 20) throw bad('انت في ٢٠ جروب، ده أقصى عدد.');
      await q('INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1,$2,$3)', [g.id, uid, clock()]);
      return g.id;
    });
    res.json({ id });
  }));
  const calls = mountCalls({ app, wrap, needUser, membership, db, limit, HttpError, now: Date.now });
  app.get('/api/groups/:id', wrap(async (req, res) => {
    const uid = await needUser(req);
    const g = await membership(db.query, req.params.id, uid);
    const members = await memberStatus(db.query, g.id);
    res.json({ group: { id: g.id, name: g.name, description: g.description, code: g.code, isOwner: g.owner_id === uid, ownerId: g.owner_id, createdAt: g.created_at }, members, now: clock(), me: uid, callCount: calls.count(g.id) });
  }));
  app.get('/api/groups/:id/messages', wrap(async (req, res) => {
    const uid = await needUser(req);
    const g = await membership(db.query, req.params.id, uid);
    const after = Number(req.query.after || 0), before = Number(req.query.before || 0);
    const lim = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
    let rows;
    if (after > 0) rows = await db.query(`${MSG_SQL} WHERE m.group_id = $1 AND m.id > $2 ORDER BY m.id ASC LIMIT $3`, [g.id, after, lim]);
    else rows = (await db.query(`${MSG_SQL} WHERE m.group_id = $1 AND ($2 = 0 OR m.id < $2) ORDER BY m.id DESC LIMIT $3`, [g.id, before, lim + 1])).reverse();
    let more = false;
    if (!(after > 0) && rows.length > lim) { rows = rows.slice(1); more = true; }
    res.json({ messages: rows.map(r => msgOut(r, uid)), hasMore: more });
  }));
  app.post('/api/groups/:id/messages', wrap(async (req, res) => {
    const uid = await needUser(req);
    limit(`msg:${uid}`, 30, 60000);
    const g = await membership(db.query, req.params.id, uid);
    const body = cleanText(req.body.body, 1000);
    const ph = readMsgPhoto(req.body);
    const au = readMsgAudio(req.body);
    if (!body && !ph && !au) throw bad('اكتب رسالة أو ابعت صورة أو تسجيل.');
    if (ph) limit(`gphoto:${uid}`, 40, 3600000);
    if (au) limit(`gvoice:${uid}`, 40, 3600000);
    const [m] = await db.query('INSERT INTO group_messages (group_id, user_id, body, created_at, photo, photo_w, photo_h, audio, audio_mime, audio_ms) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [g.id, uid, body, clock(), ph ? ph.b64 : null, ph ? ph.w : null, ph ? ph.h : null, au ? au.b64 : null, au ? au.mime : null, au ? au.ms : null]);
    const [r] = await db.query(`${MSG_SQL} WHERE m.id = $1`, [m.id]);
    const preview = body || (ph ? '📷 صورة' : '🎤 تسجيل صوتي');
    db.query('SELECT user_id FROM group_members WHERE group_id = $1 AND user_id <> $2', [g.id, uid]).then(rows => push.send(rows.map(x => x.user_id), {
      title: `${g.name}`, body: `${r.display_name}: ${pushPayload(preview)}`, url: `/g/${g.id}/chat`, tag: `g-${g.id}`,
    })).catch(() => {});
    res.json({ message: msgOut(r, uid) });
  }));
  // Photos are served one at a time so a conversation with many of them still loads fast.
  app.get('/api/groups/:id/messages/:mid/photo', wrap(async (req, res) => {
    const uid = await needUser(req);
    const g = await membership(db.query, req.params.id, uid);
    const [m] = await db.query('SELECT photo FROM group_messages WHERE id = $1 AND group_id = $2 AND deleted_at IS NULL', [Number(req.params.mid), g.id]);
    if (!m || !m.photo) throw new HttpError(404, 'مفيش صورة.');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.send(Buffer.from(m.photo, 'base64'));
  }));
  const sendMedia = (req, res, buf, mime) => {
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('Accept-Ranges', 'bytes');
    const range = req.headers.range;
    const rm = range && /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (!rm) {
      res.setHeader('Content-Length', buf.length);
      return res.end(buf);
    }
    let start = rm[1] === '' ? null : Number(rm[1]);
    let end = rm[2] === '' ? null : Number(rm[2]);
    if (start === null) { start = Math.max(0, buf.length - (end || 0)); end = buf.length - 1; }
    else if (end === null || end >= buf.length) end = buf.length - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= buf.length) {
      res.status(416); res.setHeader('Content-Range', `bytes */${buf.length}`);
      return res.end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${buf.length}`);
    res.setHeader('Content-Length', end - start + 1);
    res.end(buf.subarray(start, end + 1));
  };
  app.get('/api/groups/:id/messages/:mid/audio', wrap(async (req, res) => {
    const uid = await needUser(req);
    const g = await membership(db.query, req.params.id, uid);
    const [m] = await db.query('SELECT audio, audio_mime FROM group_messages WHERE id = $1 AND group_id = $2 AND deleted_at IS NULL', [Number(req.params.mid), g.id]);
    if (!m || !m.audio) throw new HttpError(404, 'مفيش تسجيل.');
    sendMedia(req, res, Buffer.from(m.audio, 'base64'), m.audio_mime || 'audio/mp4');
  }));
  // Only the sender can change what they wrote; the text is kept with an "edited" mark.
  app.post('/api/groups/:id/messages/:mid/edit', wrap(async (req, res) => {
    const uid = await needUser(req);
    limit(`edit:${uid}`, 60, 60000);
    const g = await membership(db.query, req.params.id, uid);
    const [m] = await db.query('SELECT id, user_id, photo, audio, deleted_at FROM group_messages WHERE id = $1 AND group_id = $2', [Number(req.params.mid), g.id]);
    if (!m) throw new HttpError(404, 'الرسالة مش موجودة.');
    if (m.user_id !== uid) throw new HttpError(403, 'مينفعش تعدل رسالة حد.');
    if (m.deleted_at) throw bad('الرسالة دي اتمسحت.');
    if (m.photo || m.audio) throw bad('الصور والتسجيلات مينفعش تتعدل، امسحها وابعت غيرها.');
    const body = cleanText(req.body.body, 1000);
    if (!body) throw bad('اكتب الرسالة.');
    await db.query('UPDATE group_messages SET body = $2, edited_at = $3 WHERE id = $1', [m.id, body, clock()]);
    const [r] = await db.query(`${MSG_SQL} WHERE m.id = $1`, [m.id]);
    res.json({ message: msgOut(r, uid) });
  }));
  // Messages are never erased: deleting hides the text but keeps the row.
  app.post('/api/groups/:id/messages/:mid/delete', wrap(async (req, res) => {
    const uid = await needUser(req);
    const g = await membership(db.query, req.params.id, uid);
    const [m] = await db.query('SELECT id, user_id FROM group_messages WHERE id = $1 AND group_id = $2', [Number(req.params.mid), g.id]);
    if (!m) throw new HttpError(404, 'الرسالة مش موجودة.');
    if (m.user_id !== uid && g.owner_id !== uid) throw new HttpError(403, 'مينفعش تمسح رسالة حد.');
    await db.query('UPDATE group_messages SET deleted_at = $2 WHERE id = $1 AND deleted_at IS NULL', [m.id, clock()]);
    res.json({ ok: true });
  }));
  app.post('/api/groups/:id/leave', wrap(async (req, res) => {
    const uid = await needUser(req);
    await db.tx(async q => {
      const g = await membership(q, req.params.id, uid);
      await q('SELECT pg_advisory_xact_lock($1)', [-g.id]);
      await q('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [g.id, uid]);
      if (g.owner_id === uid) {
        const [next] = await q('SELECT user_id FROM group_members WHERE group_id = $1 ORDER BY joined_at LIMIT 1', [g.id]);
        if (next) await q('UPDATE groups SET owner_id = $2 WHERE id = $1', [g.id, next.user_id]);
      }
    });
    res.json({ ok: true });
  }));
  app.post('/api/groups/:id/kick', wrap(async (req, res) => {
    const uid = await needUser(req);
    const g = await membership(db.query, req.params.id, uid);
    if (g.owner_id !== uid) throw new HttpError(403, 'صاحب الجروب بس يقدر يشيل حد.');
    const target = Number(req.body.userId);
    if (target === uid) throw bad('استخدم «اخرج من الجروب».');
    await db.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [g.id, target]);
    res.json({ ok: true });
  }));
  app.post('/api/groups/:id/code', wrap(async (req, res) => {
    const uid = await needUser(req);
    const g = await membership(db.query, req.params.id, uid);
    if (g.owner_id !== uid) throw new HttpError(403, 'صاحب الجروب بس يغير الكود.');
    const code = newCode();
    await db.query('UPDATE groups SET code = $2 WHERE id = $1', [g.id, code]);
    res.json({ code });
  }));

  // ----- notifications (web push) -----
  let lastSweep = 0;
  async function sweepNudges() {
    lastSweep = Date.now();
    try {
      const due = await db.query('SELECT user_id, due_at, stopped_at FROM study_nudges n WHERE n.due_at <= $1 AND EXISTS (SELECT 1 FROM users u WHERE u.id = n.user_id AND u.push_enabled = TRUE AND u.blocked_at IS NULL)', [clock()]);
      for (const row of due) {
        const next = Number(row.due_at) + NUDGE_AFTER_MS;
        await push.send([row.user_id], { title: 'يلا نرجع نذاكر', body: 'بقالك ٣٠ دقيقة واقف. ابدأ جلسة صغيرة وكمّل.', url: '/', tag: 'nudge' });
        if (next <= Number(row.stopped_at) + NUDGE_MAX_MS) await db.query('UPDATE study_nudges SET due_at = $2 WHERE user_id = $1', [row.user_id, next]);
        else await db.query('DELETE FROM study_nudges WHERE user_id = $1', [row.user_id]);
      }
    } catch {}
  }
  const nudgeTimer = setInterval(() => { if (inAlertWindow(clock())) void sweepNudges(); }, 60000);
  if (nudgeTimer.unref) nudgeTimer.unref();
  app.locals.sweepNudges = sweepNudges; // tests call this instead of waiting a minute

  const pushPayload = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);

  // ----- to-do reminders -----
  // A task notifies once, at its due time, and only while it is still open:
  // marking it done or deleting it means no reminder.
  async function sweepTasks() {
    try {
      const due = await db.query('SELECT id, user_id, title FROM tasks WHERE due_at <= $1 AND done_at IS NULL AND deleted_at IS NULL AND reminded_at IS NULL ORDER BY due_at LIMIT 200', [clock()]);
      for (const row of due) {
        await push.send([row.user_id], { title: 'تذكير بمهمة', body: pushPayload(row.title), url: '/tasks', tag: `task-${row.id}` });
        await db.query('UPDATE tasks SET reminded_at = $2 WHERE id = $1 AND reminded_at IS NULL', [row.id, clock()]);
      }
    } catch {}
  }
  const taskTimer = setInterval(() => { if (inAlertWindow(clock())) void sweepTasks(); }, 60000);
  if (taskTimer.unref) taskTimer.unref();
  app.locals.sweepTasks = sweepTasks; // tests call this instead of waiting a minute

  // ----- streak reminder -----
  // In the evening, if today's target is not reached yet and there is a streak
  // to lose, one push goes out. The user row remembers the day it was sent, so
  // it never repeats for the same study day, and push_enabled is respected by
  // push.send. The window runs from STREAK_HOUR (default 20:00 local) until the
  // study day ends at 5 AM, so a sleeping free instance still catches up.
  const STREAK_HOUR = Math.min(23, Math.max(0, Number(process.env.STREAK_HOUR || 20)));
  async function sweepStreak() {
    try {
      const now = clock();
      const rows = await db.query(`SELECT u.id, u.tz, u.streak_nudge_day, u.streak_seed_day, s.data FROM users u JOIN user_state s ON s.user_id = u.id WHERE u.push_enabled = TRUE AND u.blocked_at IS NULL AND EXISTS (SELECT 1 FROM push_subs p WHERE p.user_id = u.id)`);
      for (const r of rows) {
        const tz = validTz(r.tz) ? r.tz : DEFAULT_TZ;
        if (hourIn(now, tz) < STREAK_HOUR) continue;
        const today = dayKey(now, tz);
        if (r.streak_nudge_day === today) continue;
        let state;
        try { state = JSON.parse(r.data); } catch { continue; }
        const days = await dayMap((sql, p) => db.query(sql, p), r.id);
        addLive(days, state, now, tz);
        const st = streakStats(days, today, (Number(state.target) || 0) * 3600000, r.streak_seed_day);
        await db.query('UPDATE users SET streak_nudge_day = $2 WHERE id = $1', [r.id, today]);
        if (st.current < 1 || st.todayReached) continue;
        await push.send([r.id], {
          title: 'سلسلتك على وشك تنكسر',
          body: `لسه محققتش هدف النهاردة (${state.target} ساعة) وسلسلتك ${st.current} يوم. كمّل قبل ما اليوم يخلص.`,
          url: '/', tag: 'streak',
        });
      }
    } catch {}
  }
  const streakTimer = setInterval(() => { if (inAlertWindow(clock())) void sweepStreak(); }, 60000);
  if (streakTimer.unref) streakTimer.unref();
  app.locals.sweepStreak = sweepStreak; // tests call this instead of waiting a minute

  // ----- character food reminders -----
  // Three pushes a day at 11:00, 18:00 and 23:00 (the user's own timezone) remind
  // the user to feed the character while the study day can still be saved: the day
  // closes at 05:00 and a day short of FOOD_TARGET costs a strike. A slot only
  // speaks up when today's food is still short of the target, so a fed character
  // never gets a message. The hours left before the close set the tone: a nudge
  // while there is time, urgency in the last stretch, and the death warning once
  // the coming close would really kill it (strikes >= 1). A sleeping free instance
  // can wake late, so a slot still counts for 3 hours after its start. The user row
  // remembers the last slot handled, so each slot sends at most one message.
  const PET_SLOTS = [11, 18, 23];
  async function sweepPetDanger() {
    try {
      const now = clock();
      const rows = await db.query(`SELECT u.id, u.tz, u.pet_nudge FROM users u WHERE u.push_enabled = TRUE AND u.blocked_at IS NULL AND EXISTS (SELECT 1 FROM push_subs p WHERE p.user_id = u.id)`);
      for (const r of rows) {
        const tz = validTz(r.tz) ? r.tz : DEFAULT_TZ;
        const hour = hourIn(now, tz);
        const slot = [...PET_SLOTS].reverse().find(h => hour >= h && hour < h + 3);
        if (slot === undefined) continue;
        const key = `${dayKey(now, tz)}|${slot}`;
        if (r.pet_nudge === key) continue;
        await db.query('UPDATE users SET pet_nudge = $2 WHERE id = $1', [r.id, key]);
        const ctx = await loadUser(db.query, r.id, now);
        if (!ctx) continue;
        const pet = ctx.state.pet;
        const foodToday = pet.meals.filter(m => m[0] === ctx.today).reduce((a, m) => a + m[2], 0);
        const missing = FOOD_TARGET - foodToday;
        if (missing <= 0) continue; // fed today: the character is fine, stay quiet
        const hoursLeft = Math.max(1, Math.round((nextBoundary(now, tz) - now) / 3600000));
        const hours = hoursLeft === 1 ? 'ساعة' : hoursLeft === 2 ? 'ساعتين' : hoursLeft <= 10 ? `${hoursLeft} ساعات` : `${hoursLeft} ساعة`;
        const need = `ناقصها ${missing} من ${FOOD_TARGET}`;
        const when = `فاضل ${hours} على قفل اليوم`;
        const deadly = pet.strikes >= 1;
        const late = hoursLeft <= 6;
        await push.send([r.id], {
          title: deadly ? 'الشخصية هتموت!' : late ? 'الشخصية جعانة ومفيش وقت' : 'الشخصية جعانة',
          body: deadly
            ? `${need}. لو اليوم خلص كده هتموت وكل اللي اشتريته هيضيع. ${when}، أكّلها دلوقتي.`
            : late
              ? `${need} و${when}. لو خلص كده صحتها هتنزل النص. أكّلها قبل ما الوقت يخلص.`
              : `${need} و${when}. كمّلها قبل ما اليوم يخلص عشان ما تتعاقبش.`,
          url: '/character', tag: 'pet-danger',
        });
      }
    } catch {}
  }
  const petTimer = setInterval(() => { if (inAlertWindow(clock())) void sweepPetDanger(); }, 60000);
  if (petTimer.unref) petTimer.unref();
  app.locals.sweepPetDanger = sweepPetDanger; // tests call this instead of waiting a minute
  app.get('/api/push/state', wrap(async (req, res) => {
    const uid = await needUser(req);
    const [u] = await db.query('SELECT push_enabled FROM users WHERE id = $1', [uid]);
    const [{ n }] = await db.query('SELECT count(*)::int AS n FROM push_subs WHERE user_id = $1', [uid]);
    res.json({ ready: push.ready, key: push.publicKey, on: !!u?.push_enabled, devices: n });
  }));
  app.post('/api/push/subscribe', wrap(async (req, res) => {
    const uid = await needUser(req);
    if (!push.ready) throw new HttpError(503, 'الإشعارات مش متظبطة على السيرفر دلوقتي.');
    const s = req.body?.subscription || req.body || {};
    const endpoint = String(s.endpoint || '').trim();
    const p256dh = String(s.keys?.p256dh || '').trim();
    const auth = String(s.keys?.auth || '').trim();
    if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000) throw bad('الاشتراك ده مش سليم.');
    if (!p256dh || !auth || p256dh.length > 200 || auth.length > 100) throw bad('الاشتراك ده مش سليم.');
    await db.query('INSERT INTO push_subs (user_id, endpoint, p256dh, auth, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (endpoint) DO UPDATE SET user_id = $1, p256dh = $3, auth = $4', [uid, endpoint, p256dh, auth, clock()]);
    await db.query('UPDATE users SET push_enabled = TRUE WHERE id = $1', [uid]);
    res.json({ ok: true, message: 'الإشعارات شغالة على الجهاز ده.' });
  }));
  app.post('/api/push/unsubscribe', wrap(async (req, res) => {
    const uid = await needUser(req);
    const endpoint = String(req.body?.endpoint || '').trim();
    if (endpoint) await db.query('DELETE FROM push_subs WHERE user_id = $1 AND endpoint = $2', [uid, endpoint]);
    else await db.query('DELETE FROM push_subs WHERE user_id = $1', [uid]);
    res.json({ ok: true, message: 'الإشعارات وقفت على الجهاز ده.' });
  }));
  app.post('/api/push/settings', wrap(async (req, res) => {
    const uid = await needUser(req);
    const on = !!req.body?.on;
    await db.query('UPDATE users SET push_enabled = $2 WHERE id = $1', [uid, on]);
    res.json({ ok: true, on, message: on ? 'الإشعارات اتفعلت.' : 'الإشعارات اتقفلت.' });
  }));

  // ----- to-do list -----
  const taskTitle = t => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  app.post('/api/tasks', mutate(async (ctx, b) => {
    const title = taskTitle(b.title);
    if (!title) throw bad('اكتب اسم المهمة الأول.');
    const dueAt = Number(b.dueAt);
    if (!Number.isFinite(dueAt) || dueAt <= 0) throw bad('اختار التاريخ والوقت.');
    if (dueAt > ctx.now + 3 * 366 * 86400000) throw bad('التاريخ ده بعيد أوي.');
    await ctx.q('INSERT INTO tasks (user_id, title, due_at, created_at) VALUES ($1,$2,$3,$4)', [ctx.id, title, Math.round(dueAt), ctx.now]);
    return { message: 'المهمة اتضافت.' };
  }));
  app.post('/api/tasks/done', mutate(async (ctx, b) => {
    const id = Number(b.id);
    const done = !!b.done;
    const rows = await ctx.q('UPDATE tasks SET done_at = $3 WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING id', [id, ctx.id, done ? ctx.now : null]);
    if (!rows.length) throw new HttpError(404, 'المهمة مش موجودة.');
    return { message: done ? 'تمام، خلصتها.' : 'رجّعت المهمة.' };
  }));
  app.post('/api/tasks/delete', mutate(async (ctx, b) => {
    const id = Number(b.id);
    const rows = await ctx.q('UPDATE tasks SET deleted_at = $3 WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING id', [id, ctx.id, ctx.now]);
    if (!rows.length) throw new HttpError(404, 'المهمة مش موجودة.');
    return { message: 'المهمة اتمسحت.' };
  }));

  // ----- quiz: multiple choice questions built from a page the user types -----
  // Runs fully on our own server: no AI service, no API key, no cost.
  const quizMeta = r => ({ id: Number(r.id), title: r.title, count: JSON.parse(r.questions).length, createdAt: Number(r.created_at) });
  app.get('/api/quiz', wrap(async (req, res) => {
    const uid = await needUser(req);
    const rows = await db.query(`SELECT q.id, q.title, q.questions, q.created_at,
        (SELECT MAX(a.score) FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.user_id = q.user_id) AS best,
        (SELECT COUNT(*)::int FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.user_id = q.user_id) AS tries
      FROM quizzes q WHERE q.user_id = $1 AND q.deleted_at IS NULL ORDER BY q.created_at DESC LIMIT 40`, [uid]);
    res.json({ quizzes: rows.map(r => ({ ...quizMeta(r), best: r.best === null ? null : Number(r.best), tries: Number(r.tries) })), now: clock() });
  }));
  app.post('/api/quiz', wrap(async (req, res) => {
    const uid = await needUser(req);
    limit(`quiz:${uid}`, 20, 60000);
    const text = String(req.body?.text ?? '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 8000);
    if (text.replace(/\s/g, '').length < 60) throw bad('اكتب أو الزق نص الصفحة الأول — سطرين على الأقل.');
    const count = Math.max(3, Math.min(20, Number(req.body?.count) || 8));
    const qs = makeQuestions(text, { count });
    if (qs.length < 2) throw bad('النص مش كفاية. زوّد كام جملة كمان وجرب تاني.');
    const title = String(req.body?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || text.slice(0, 40);
    const [row] = await db.query('INSERT INTO quizzes (user_id, title, source, questions, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING id', [uid, title, text, JSON.stringify(qs), clock()]);
    res.json({ id: Number(row.id), title, count: qs.length, now: clock() });
  }));
  app.post('/api/quiz/photo', wrap(async (req, res) => {
    const uid = await needUser(req);
    limit(`quizphoto:${uid}`, 6, 60000);
    const count = Math.max(3, Math.min(20, Number(req.body?.count) || 8));
    let out;
    try { out = await (app.locals.readImage || readNotesImage)(req.body?.photo, { count }); }
    catch (e) {
      if (e.code === 'NO_KEY') throw new HttpError(503, 'قراءة الصور مش متفعلة لسه.');
      if (e.code === 'BAD_IMAGE') throw bad('الصورة مش مقروءة. اختار صورة JPG أو PNG.');
      if (e.code === 'BUSY') throw new HttpError(429, 'قراءة الصور مشغولة دلوقتي. جرب بعد دقيقة.');
      throw new HttpError(502, 'معرفتش أقرأ الصورة دي. جرب صورة أوضح.');
    }
    if (out.questions.length < 2) throw bad('معرفتش ألاقي كلام كفاية في الصورة. صوّر الصفحة أقرب وأوضح.');
    const title = String(req.body?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || out.title || 'كويز من صورة';
    const [row] = await db.query('INSERT INTO quizzes (user_id, title, source, questions, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING id', [uid, title, out.text || '(صورة)', JSON.stringify(out.questions), clock()]);
    res.json({ id: Number(row.id), title, count: out.questions.length, now: clock() });
  }));
  app.get('/api/quiz/:id', wrap(async (req, res) => {
    const uid = await needUser(req);
    const id = Number(req.params.id);
    const [row] = await db.query('SELECT id, title, questions, created_at FROM quizzes WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL', [id, uid]);
    if (!row) throw new HttpError(404, 'الكويز ده مش موجود.');
    const qs = JSON.parse(row.questions).map((x, i) => ({ n: i + 1, q: x.q, options: x.options }));
    const [best] = await db.query('SELECT MAX(score) AS b, COUNT(*)::int AS t FROM quiz_attempts WHERE quiz_id = $1 AND user_id = $2', [id, uid]);
    res.json({ quiz: { id: Number(row.id), title: row.title, createdAt: Number(row.created_at), questions: qs, best: best.b === null ? null : Number(best.b), tries: Number(best.t) }, now: clock() });
  }));
  app.post('/api/quiz/:id/submit', wrap(async (req, res) => {
    const uid = await needUser(req);
    const id = Number(req.params.id);
    const [row] = await db.query('SELECT id, questions FROM quizzes WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL', [id, uid]);
    if (!row) throw new HttpError(404, 'الكويز ده مش موجود.');
    const qs = JSON.parse(row.questions);
    const answers = Array.isArray(req.body?.answers) ? req.body.answers.map(v => Number(v)) : [];
    const graded = qs.map((x, i) => ({ n: i + 1, ok: answers[i] === x.answer, correct: x.options[x.answer] }));
    const score = graded.filter(g => g.ok).length;
    await db.query('INSERT INTO quiz_attempts (quiz_id, user_id, score, total, created_at) VALUES ($1,$2,$3,$4,$5)', [id, uid, score, qs.length, clock()]);
    res.json({ score, total: qs.length, graded, now: clock() });
  }));
  app.post('/api/quiz/:id/delete', wrap(async (req, res) => {
    const uid = await needUser(req);
    const id = Number(req.params.id);
    const rows = await db.query('UPDATE quizzes SET deleted_at = $3 WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL RETURNING id', [id, uid, clock()]);
    if (!rows.length) throw new HttpError(404, 'الكويز ده مش موجود.');
    res.json({ ok: true, message: 'الكويز اتمسح.', now: clock() });
  }));

  // ----- static -----
  app.get('/sw.js', (req, res) => {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'public', 'sw.js'));
  });
  // Wordmark font, kept in code so the deploy stays text-only.
  const fontBuf = Buffer.from(FONT, 'base64');
  app.get('/fonts/rafeeq.woff2', (req, res) => {
    res.setHeader('Content-Type', 'font/woff2');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.send(fontBuf);
  });
  const iconBufs = Object.fromEntries(Object.entries(ICONS).map(([k, v]) => [k, Buffer.from(v, 'base64')]));
  app.get('/manifest.webmanifest', (req, res) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(JSON.stringify({
      name: 'رفيق', short_name: 'رفيق', lang: 'ar', dir: 'rtl',
      id: '/', start_url: '/', scope: '/', display: 'standalone',
      background_color: '#070b16', theme_color: '#070b16',
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
    }));
  });
  app.get(['/icons/:name', '/apple-touch-icon.png'], (req, res) => {
    const buf = iconBufs[req.params.name || 'apple-touch-icon.png'];
    if (!buf) return res.status(404).end();
    res.setHeader('Content-Type', 'image/png'); res.setHeader('Cache-Control', 'public, max-age=86400'); res.send(buf);
  });
  app.use(express.static(path.join(__dirname, 'public'), { maxAge: PROD ? '5m' : 0, index: false }));
  // ----- friends and private one-to-one chat (friends only, never public) -----
  const friendRow = async (a, b) => (await db.query('SELECT id, requester_id, addressee_id, status FROM friendships WHERE (requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1)', [a, b]))[0];
  const friendState = (r, me) => !r ? 'none' : r.status === 'accepted' ? 'friends' : (r.requester_id === me ? 'sent' : 'received');
  async function userByName(name) {
    const [u] = await db.query('SELECT id, username, display_name, photo_v FROM users WHERE username = $1', [String(name ?? '').toLowerCase().slice(0, 40)]);
    if (!u) throw new HttpError(404, 'مفيش حد بالاسم ده.');
    return u;
  }
  async function friendOnly(uid, name) {
    const u = await userByName(name);
    if (u.id === uid) throw bad('مينفعش تكلم نفسك.');
    const r = await friendRow(uid, u.id);
    if (!r || r.status !== 'accepted') throw new HttpError(403, 'لازم تبقوا أصحاب الأول عشان تتكلموا.');
    return u;
  }
  const peerOut = u => { let st = null; try { st = u.st ? JSON.parse(u.st) : null; } catch { st = null; } return { username: u.username, displayName: u.display_name, photoV: Number(u.photo_v) || 0, look: st ? st.look : null, equip: st ? st.equip : null }; };
  async function badge(uid) {
    const [a] = await db.query("SELECT COALESCE(SUM(c), 0)::int AS n FROM (SELECT COUNT(*) AS c FROM dm_messages m JOIN friendships f ON f.status = 'accepted' AND ((f.requester_id = m.from_id AND f.addressee_id = m.to_id) OR (f.requester_id = m.to_id AND f.addressee_id = m.from_id)) LEFT JOIN dm_reads r ON r.user_id = $1 AND r.peer_id = m.from_id WHERE m.to_id = $1 AND m.id > COALESCE(r.last_read_id, 0)) x", [uid]);
    const [b] = await db.query("SELECT COUNT(*)::int AS n FROM friendships WHERE addressee_id = $1 AND status = 'pending'", [uid]);
    return { unread: a.n, requests: b.n, total: a.n + b.n };
  }
  app.post('/api/friends/request', wrap(async (req, res) => {
    const uid = await needUser(req); limit(`freq:${uid}`, 30, 3600000);
    const u = await userByName(req.body?.username);
    if (u.id === uid) throw bad('مينفعش تضيف نفسك.');
    const r = await friendRow(uid, u.id);
    if (r) {
      if (r.status === 'accepted') return res.json({ state: 'friends' });
      if (r.requester_id === uid) return res.json({ state: 'sent' });
      await db.query("UPDATE friendships SET status = 'accepted' WHERE id = $1", [r.id]);
      return res.json({ state: 'friends', message: 'بقيتوا أصحاب.' });
    }
    try { await db.query("INSERT INTO friendships (requester_id, addressee_id, status, created_at) VALUES ($1, $2, 'pending', $3)", [uid, u.id, clock()]); }
    catch (e) { if (!/unique|duplicate/i.test(String(e.message))) throw e; }
    db.query('SELECT display_name, username FROM users WHERE id = $1', [uid]).then(([me]) => push.send([u.id], {
      title: 'طلب صداقة جديد', body: `${me?.display_name || me?.username || 'حد'} عايز يبقى صاحبك`, url: '/friends', tag: 'friend',
    })).catch(() => {});
    res.json({ state: 'sent', message: 'اتبعت طلب الصداقة.' });
  }));
  app.post('/api/friends/respond', wrap(async (req, res) => {
    const uid = await needUser(req); limit(`fresp:${uid}`, 60, 3600000);
    const u = await userByName(req.body?.username);
    const r = await friendRow(uid, u.id);
    if (!r || r.status !== 'pending' || r.addressee_id !== uid) throw bad('مفيش طلب من الشخص ده.');
    if (req.body?.accept) { await db.query("UPDATE friendships SET status = 'accepted' WHERE id = $1", [r.id]); res.json({ state: 'friends', message: 'بقيتوا أصحاب.' }); }
    else { await db.query('DELETE FROM friendships WHERE id = $1', [r.id]); res.json({ state: 'none', message: 'اترفض الطلب.' }); }
  }));
  app.post('/api/friends/remove', wrap(async (req, res) => {
    const uid = await needUser(req); limit(`frem:${uid}`, 60, 3600000);
    const u = await userByName(req.body?.username);
    const r = await friendRow(uid, u.id);
    if (r && (r.status === 'accepted' || r.requester_id === uid)) await db.query('DELETE FROM friendships WHERE id = $1', [r.id]);
    res.json({ state: 'none', message: r && r.status === 'accepted' ? 'اتشال من الأصحاب.' : 'اتلغى الطلب.' });
  }));
  app.get('/api/friends', wrap(async (req, res) => {
    const uid = await needUser(req);
    const rows = await db.query("SELECT f.requester_id, f.status, f.created_at, u.id AS pid, u.username, u.display_name, u.photo_v, s.data AS st FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END LEFT JOIN user_state s ON s.user_id = u.id WHERE f.requester_id = $1 OR f.addressee_id = $1 ORDER BY f.created_at DESC", [uid]);
    const accepted = rows.filter(r => r.status === 'accepted');
    const ids = accepted.map(r => r.pid);
    const last = ids.length ? await db.query('SELECT DISTINCT ON (peer) peer, body, created_at, from_id FROM (SELECT CASE WHEN from_id = $1 THEN to_id ELSE from_id END AS peer, id, body, created_at, from_id FROM dm_messages WHERE from_id = $1 OR to_id = $1) m WHERE peer = ANY($2) ORDER BY peer, id DESC', [uid, ids]) : [];
    const unread = ids.length ? await db.query('SELECT m.from_id AS peer, COUNT(*)::int AS n FROM dm_messages m LEFT JOIN dm_reads r ON r.user_id = $1 AND r.peer_id = m.from_id WHERE m.to_id = $1 AND m.id > COALESCE(r.last_read_id, 0) AND m.from_id = ANY($2) GROUP BY m.from_id', [uid, ids]) : [];
    const friends = accepted.map(r => { const l = last.find(x => x.peer === r.pid); const un = unread.find(x => x.peer === r.pid); return { ...peerOut(r), unread: un ? un.n : 0, last: l ? { body: String(l.body).slice(0, 80), at: l.created_at, mine: l.from_id === uid } : null }; })
      .sort((a, b) => (b.last ? b.last.at : 0) - (a.last ? a.last.at : 0) || a.displayName.localeCompare(b.displayName));
    res.json({ friends, incoming: rows.filter(r => r.status === 'pending' && r.requester_id !== uid).map(peerOut), outgoing: rows.filter(r => r.status === 'pending' && r.requester_id === uid).map(peerOut), badge: (await badge(uid)).total, now: clock() });
  }));
  app.get('/api/friends/badge', wrap(async (req, res) => { const uid = await needUser(req); res.json(await badge(uid)); }));
  app.get('/api/dm/:username', wrap(async (req, res) => {
    const uid = await needUser(req);
    const peer = await friendOnly(uid, req.params.username);
    const after = Number(req.query.after || 0), before = Number(req.query.before || 0);
    const lim = 50;
    const cond = '((from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1))';
    let rows, hasMore = false;
    const DM_COLS = 'id, from_id, body, created_at, deleted_at, edited_at, photo_w, photo_h, photo IS NOT NULL AS has_photo, audio_ms, audio IS NOT NULL AS has_audio';
    if (after > 0) rows = await db.query(`SELECT ${DM_COLS} FROM dm_messages WHERE ${cond} AND id > $3 ORDER BY id ASC LIMIT 200`, [uid, peer.id, after]);
    else {
      rows = await db.query(`SELECT ${DM_COLS} FROM dm_messages WHERE ${cond} ${before > 0 ? 'AND id < $3' : ''} ORDER BY id DESC LIMIT ${lim + 1}`, before > 0 ? [uid, peer.id, before] : [uid, peer.id]);
      hasMore = rows.length > lim; rows = rows.slice(0, lim).reverse();
    }
    const [mx] = await db.query('SELECT COALESCE(MAX(id), 0) AS m FROM dm_messages WHERE from_id = $2 AND to_id = $1', [uid, peer.id]);
    if (mx.m > 0) await db.query('INSERT INTO dm_reads (user_id, peer_id, last_read_id) VALUES ($1, $2, $3) ON CONFLICT (user_id, peer_id) DO UPDATE SET last_read_id = GREATEST(dm_reads.last_read_id, EXCLUDED.last_read_id)', [uid, peer.id, mx.m]);
    res.json({ peer: peerOut(peer), messages: rows.map(r => ({ id: r.id, mine: r.from_id === uid, deleted: !!r.deleted_at, editedAt: Number(r.edited_at) || 0, body: r.deleted_at ? '' : r.body, photo: !!r.has_photo && !r.deleted_at, w: r.photo_w || 0, h: r.photo_h || 0, audio: !!r.has_audio && !r.deleted_at, ms: r.audio_ms || 0, at: r.created_at })), hasMore, now: clock() });
  }));
  app.post('/api/dm/:username', wrap(async (req, res) => {
    const uid = await needUser(req); limit(`dm:${uid}`, 40, 60000);
    const peer = await friendOnly(uid, req.params.username);
    const body = cleanText(req.body?.body, 1000);
    const ph = readMsgPhoto(req.body);
    const au = readMsgAudio(req.body);
    if (!body && !ph && !au) throw bad('اكتب رسالة أو ابعت صورة أو تسجيل.');
    if (ph) limit(`dmphoto:${uid}`, 40, 3600000);
    if (au) limit(`dmvoice:${uid}`, 40, 3600000);
    const [m] = await db.query('INSERT INTO dm_messages (from_id, to_id, body, created_at, photo, photo_w, photo_h, audio, audio_mime, audio_ms) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, created_at', [uid, peer.id, body, clock(), ph ? ph.b64 : null, ph ? ph.w : null, ph ? ph.h : null, au ? au.b64 : null, au ? au.mime : null, au ? au.ms : null]);
    const preview = body || (ph ? '📷 صورة' : '🎤 تسجيل صوتي');
    db.query('SELECT display_name, username FROM users WHERE id = $1', [uid]).then(([me]) => push.send([peer.id], {
      title: `${me?.display_name || 'رسالة جديدة'} بعتلك رسالة`, body: pushPayload(preview), url: `/m/${encodeURIComponent(me?.username || '')}`, tag: `dm-${uid}`,
    })).catch(() => {});
    res.json({ message: { id: m.id, mine: true, body, photo: !!ph, w: ph ? ph.w : 0, h: ph ? ph.h : 0, audio: !!au, ms: au ? au.ms : 0, at: m.created_at } });
  }));

  // A private photo is visible only to the two friends in the conversation.
  app.get('/api/dm/photo/:mid', wrap(async (req, res) => {
    const uid = await needUser(req);
    const [m] = await db.query('SELECT photo FROM dm_messages WHERE id = $1 AND deleted_at IS NULL AND (from_id = $2 OR to_id = $2)', [Number(req.params.mid), uid]);
    if (!m || !m.photo) throw new HttpError(404, 'مفيش صورة.');
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.send(Buffer.from(m.photo, 'base64'));
  }));
  const dmMine = async (uid, mid) => {
    const [m] = await db.query('SELECT id, from_id, photo, audio, deleted_at FROM dm_messages WHERE id = $1', [Number(mid)]);
    if (!m) throw new HttpError(404, 'الرسالة مش موجودة.');
    if (m.from_id !== uid) throw new HttpError(403, 'مينفعش تعدل أو تمسح رسالة حد تاني.');
    return m;
  };
  app.post('/api/dm/:username/messages/:mid/edit', wrap(async (req, res) => {
    const uid = await needUser(req); limit(`dmedit:${uid}`, 60, 60000);
    await friendOnly(uid, req.params.username);
    const m = await dmMine(uid, req.params.mid);
    if (m.deleted_at) throw bad('الرسالة دي اتمسحت.');
    if (m.photo || m.audio) throw bad('الصور والتسجيلات مينفعش تتعدل، امسحها وابعت غيرها.');
    const body = cleanText(req.body.body, 1000);
    if (!body) throw bad('اكتب الرسالة.');
    const at = clock();
    await db.query('UPDATE dm_messages SET body = $2, edited_at = $3 WHERE id = $1', [m.id, body, at]);
    res.json({ message: { id: m.id, mine: true, deleted: false, editedAt: at, body, photo: false, audio: false, ms: 0, at } });
  }));
  app.post('/api/dm/:username/messages/:mid/delete', wrap(async (req, res) => {
    const uid = await needUser(req);
    await friendOnly(uid, req.params.username);
    const m = await dmMine(uid, req.params.mid);
    await db.query('UPDATE dm_messages SET deleted_at = $2 WHERE id = $1 AND deleted_at IS NULL', [m.id, clock()]);
    res.json({ ok: true });
  }));
  app.get('/api/dm/audio/:mid', wrap(async (req, res) => {
    const uid = await needUser(req);
    const [m] = await db.query('SELECT audio, audio_mime FROM dm_messages WHERE id = $1 AND deleted_at IS NULL AND (from_id = $2 OR to_id = $2)', [Number(req.params.mid), uid]);
    if (!m || !m.audio) throw new HttpError(404, 'مفيش تسجيل.');
    sendMedia(req, res, Buffer.from(m.audio, 'base64'), m.audio_mime || 'audio/mp4');
  }));
  // ---------- admin: see every account and control it ----------
  const adminUser = async username => {
    const [u] = await db.query('SELECT id, username, display_name, is_admin, blocked_at FROM users WHERE username = $1', [String(username || '').trim().toLowerCase()]);
    if (!u) throw new HttpError(404, 'المستخدم ده مش موجود.');
    return u;
  };
  app.get('/api/admin/users', wrap(async (req, res) => {
    const uid = await needAdmin(req);
    const qq = String(req.query.q || '').trim().slice(0, 40);
    const rows = await db.query(`SELECT u.id, u.username, u.display_name, u.created_at, u.is_admin, u.blocked_at, u.blocked_reason,
      (SELECT max(s.end_ms) FROM study_sessions s WHERE s.user_id = u.id) AS last_study,
      (SELECT max(m.created_at) FROM group_messages m WHERE m.user_id = u.id) AS last_group,
      (SELECT max(d.created_at) FROM dm_messages d WHERE d.from_id = u.id) AS last_dm,
      (SELECT max(t.created_at) FROM auth_tokens t WHERE t.user_id = u.id) AS last_login,
      (SELECT count(*)::int FROM group_members gm WHERE gm.user_id = u.id) AS groups
      FROM users u WHERE ($1 = '' OR u.username ILIKE $2 OR u.display_name ILIKE $2) ORDER BY u.created_at DESC LIMIT 200`, [qq, `%${qq}%`]);
    res.json({
      now: clock(), me: uid, meOwner: isOwnerName((rows.find(r => r.id === uid) || {}).username) || await (async () => { const [m] = await db.query('SELECT username FROM users WHERE id = $1', [uid]); return isOwnerName(m && m.username); })(),
      users: rows.map(r => ({
        id: r.id, username: r.username, displayName: r.display_name, joined: r.created_at,
        admin: isAdminRow(r), blocked: !!r.blocked_at, blockedReason: r.blocked_reason || '',
        protectedUser: isProtected(r), owner: isOwnerName(r.username), lastAt: Math.max(Number(r.last_study) || 0, Number(r.last_group) || 0, Number(r.last_dm) || 0, Number(r.last_login) || 0),
        groups: r.groups || 0,
      })),
    });
  }));
  app.post('/api/admin/block', wrap(async (req, res) => {
    const uid = await needAdmin(req);
    const u = await adminUser(req.body.username);
    if (isOwnerName(u.username)) throw new HttpError(403, 'صاحب التطبيق محدش يقدر يعمل فيه حاجة.');
    if (u.id === uid) throw bad('مينفعش تحظر نفسك.');
    if (isAdminRow(u)) throw bad('مينفعش تحظر أدمن تاني. شيل صلاحية الأدمن الأول.');
    if (isProtected(u)) throw bad('الحساب ده محمي ومينفعش يتحظر.');
    const reason = cleanText(req.body.reason, 200);
    await db.tx(async q => {
      await q('UPDATE users SET blocked_at = $2, blocked_reason = $3, blocked_by = $4 WHERE id = $1', [u.id, clock(), reason, uid]);
      await q('DELETE FROM auth_tokens WHERE user_id = $1', [u.id]);
    });
    res.json({ ok: true, message: 'الحساب اتحظر.' });
  }));
  app.post('/api/admin/unblock', wrap(async (req, res) => {
    await needAdmin(req);
    const u = await adminUser(req.body.username);
    if (isOwnerName(u.username)) throw new HttpError(403, 'صاحب التطبيق محدش يقدر يعمل فيه حاجة.');
    await db.query('UPDATE users SET blocked_at = NULL, blocked_reason = NULL, blocked_by = NULL WHERE id = $1', [u.id]);
    res.json({ ok: true, message: 'الحساب اشتغل تاني.' });
  }));
  app.post('/api/admin/role', wrap(async (req, res) => {
    const uid = await needAdmin(req);
    const u = await adminUser(req.body.username);
    const on = !!req.body.admin;
    if (isOwnerName(u.username)) throw new HttpError(403, 'صاحب التطبيق محدش يقدر يغيّر دوره.');
    if (!on && u.id === uid) throw bad('مينفعش تشيل صلاحية الأدمن من نفسك.');
    await db.query('UPDATE users SET is_admin = $2 WHERE id = $1', [u.id, on]);
    res.json({ ok: true, message: on ? 'بقى أدمن.' : 'شيلنا صلاحية الأدمن.' });
  }));
  app.post('/api/admin/logout', wrap(async (req, res) => {
    await needAdmin(req);
    const u = await adminUser(req.body.username);
    if (isOwnerName(u.username)) throw new HttpError(403, 'صاحب التطبيق محدش يقدر يعمل فيه حاجة.');
    await db.query('DELETE FROM auth_tokens WHERE user_id = $1', [u.id]);
    res.json({ ok: true, message: 'طلعناه من كل الأجهزة.' });
  }));
  app.get(['/', '/character', '/log', '/people', '/account', '/tasks', '/groups', '/friends', '/m/:name', '/g/:id', '/g/:id/chat', '/join/:code', '/u/:name', '/wardrobe', '/quiz', '/quiz/:id', '/admin'], (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, 'public', 'index.html')); });
  app.use('/api', (req, res) => res.status(404).json({ error: 'مش موجود.' }));
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'الملف كبير أوي.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'طلب غلط.' });
    console.error(err);
    res.status(500).json({ error: 'حصلت مشكلة عندنا. جرب تاني.' });
  });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openDb();
  const app = await createApp(db);
  app.listen(PORT, () => console.log(`study app on :${PORT} (db: ${db.kind})`));
}
