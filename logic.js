// Pure helpers: study-day boundaries (5 AM to 5 AM), weeks (Saturday to Saturday), splitting.
const DAY_START_HOUR = 5;
const pad = n => String(n).padStart(2, '0');
const fmts = {};
function parts(ms, tz) {
  const f = (fmts[tz] ||= new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  const o = {};
  for (const p of f.formatToParts(ms)) o[p.type] = p.value;
  return o;
}
export function validTz(tz) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return typeof tz === 'string' && tz.length < 60; } catch { return false; } }
export function keyFromUTC(t) { return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; }
export function keyAdd(key, n) { const [y, m, d] = key.split('-').map(Number); return keyFromUTC(new Date(Date.UTC(y, m - 1, d + n))); }
export function dayKey(ms, tz) {
  const p = parts(ms, tz);
  let y = +p.year, m = +p.month, d = +p.day;
  if (+p.hour < DAY_START_HOUR) return keyFromUTC(new Date(Date.UTC(y, m - 1, d - 1)));
  return `${y}-${pad(m)}-${pad(d)}`;
}
export function weekStartKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 Sunday .. 6 Saturday
  return keyAdd(key, -((dow + 1) % 7));
}
export const weekEndKey = start => keyAdd(start, 6);
function tzOffset(ms, tz) {
  const p = parts(ms, tz);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
export function noonOf(key, tz) {
  const [y, m, d] = key.split('-').map(Number);
  const g = Date.UTC(y, m - 1, d, 12);
  return g - tzOffset(g, tz);
}
// First instant after t that belongs to a different study day.
export function nextBoundary(t, tz) {
  const k = dayKey(t, tz);
  let lo = t, hi = t + 26 * 3600000;
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (dayKey(mid, tz) === k) lo = mid; else hi = mid; }
  return hi;
}
// Split [from, to) into pieces, one per study day: [{day, start, end}]
export function split(from, to, tz) {
  const out = [];
  let t = from;
  while (t < to) {
    const b = nextBoundary(t, tz);
    const end = Math.min(to, b);
    out.push({ day: dayKey(t, tz), start: t, end });
    t = end;
  }
  return out;
}

// ---------- study streak ----------
// A day counts for the streak when its total study time reaches the daily target.
// The streak is the run of consecutive counted days ending today (or ending
// yesterday while today is still open). One missed day breaks it: it restarts at 1.
// seedDay: an explicit, per-user start day that counts as the first streak day
// even when that day missed the target. The chain never reaches back before it.
export function streakStats(dayMs, today, targetMs, seedDay) {
  const msOf = v => (typeof v === 'number' ? v : (v && Number(v.ms)) || 0);
  const reached = new Set();
  if (targetMs > 0) for (const [d, v] of dayMs) if (msOf(v) >= targetMs) reached.add(d);
  const seed = seedDay ? String(seedDay) : '';
  if (seed) reached.add(seed);
  const inRange = d => !seed || d >= seed;
  const todayReached = reached.has(today);
  let current = 0, d = todayReached ? today : keyAdd(today, -1);
  while (reached.has(d) && inRange(d)) { current++; d = keyAdd(d, -1); }
  let best = 0;
  for (const start of reached) {
    if (!inRange(start)) continue;
    if (reached.has(keyAdd(start, -1)) && inRange(keyAdd(start, -1))) continue;
    let n = 0, x = start;
    while (reached.has(x) && inRange(x)) { n++; x = keyAdd(x, 1); }
    if (n > best) best = n;
  }
  return { current, best, todayReached, atRisk: !todayReached && current > 0 };
}
// The badge upgrades every 10 days and stops changing after the last tier.
export const STREAK_TIERS = 6;
export const streakTier = current => Math.max(0, Math.min(STREAK_TIERS, Math.floor(current / 10)));
export const hourIn = (ms, tz) => +parts(ms, tz).hour;

// Character energy: how consistently the last n days hit the daily target (0-100).
export function energyOf(days, today, targetMs, n = 7) {
  const t = Number(targetMs) || 0;
  if (t <= 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const k = keyAdd(today, -i);
    const ms = days && typeof days.get === 'function' ? ((days.get(k) || {}).ms || 0) : 0;
    sum += Math.min(t, ms);
  }
  return Math.max(0, Math.min(100, Math.round((sum / (n * t)) * 100)));
}

// ---- quiz: build multiple-choice questions from a text the user typed ----
// No AI, no external service: it blanks a key word in one of the user's own
// sentences and offers three other words from the same text as distractors,
// so every question is answerable from the page it came from.
const QUIZ_STOP = new Set(('من في على عن الى إلى مع هذا هذه ذلك تلك التي الذي اللي كان كانت يكون تكون ثم لكن أو او ان أن إن ما لا لم لن قد كل بعض عند بين حتى كما هو هي هم انا أنا انت أنت نحن مثل غير بعد قبل جدا أيضاً ايضا ولا وما وهو وهي وهو ده دي كده').split(/\s+/));
const BARE = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
const cleanWord = w => String(w).replace(BARE, '');
const hash32 = str => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const rngOf = seed => { let x = seed || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; };
export function quizSentences(text) {
  return String(text ?? '')
    .replace(/\r/g, '')
    .split(/[.!?؟؛\n۔]+/)
    .map(s => s.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
}
function shuffle(list, rnd) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// Returns [{ q, options, answer, word }]. Same text always gives the same quiz.
export function makeQuestions(text, opts = {}) {
  const count = Math.max(1, Math.min(20, Number(opts.count) || 8));
  const sentences = quizSentences(text);
  const words = sentences.flatMap(s => s.split(' ')).map(cleanWord).filter(w => w.length >= 3);
  const freq = new Map();
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  const pool = [...freq.keys()].filter(w => !QUIZ_STOP.has(w));
  const out = [];
  const used = new Set();
  for (const sentence of sentences) {
    if (out.length >= count) break;
    const tokens = sentence.split(' ');
    if (tokens.length < 6) continue;
    const cands = tokens
      .map((raw, i) => ({ raw, w: cleanWord(raw), i }))
      .filter(x => x.w.length >= 4 && !QUIZ_STOP.has(x.w) && freq.get(x.w) === 1 && !used.has(x.w))
      .sort((a, b) => b.w.length - a.w.length);
    if (!cands.length) continue;
    const pick = cands[0];
    const others = pool
      .filter(w => w !== pick.w && w.length >= 3 && Math.abs(w.length - pick.w.length) <= 3)
      .sort((a, b) => hash32(pick.w + a) - hash32(pick.w + b))
      .slice(0, 3);
    if (others.length < 3) continue;
    const rnd = rngOf(hash32(sentence + '|' + pick.w));
    const options = shuffle([pick.w, ...others], rnd);
    const q = tokens.map((t, i) => (i === pick.i ? '______' : t)).join(' ');
    out.push({ q, options, answer: options.indexOf(pick.w), word: pick.w });
    used.add(pick.w);
  }
  return out;
}
