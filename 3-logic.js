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
