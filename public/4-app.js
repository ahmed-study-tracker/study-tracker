// Study tracker client. Plain JS, no build step. All rules live on the server.
const $app = document.getElementById('app');
const BRAND_SPARK = '<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="brandSpark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs><path d="M12 2.2l2.7 6.3 6.1 2.7-6.1 2.8L12 20.2l-2.7-6.2L3.2 11.2l6.1-2.7z" fill="url(#brandSpark)"/></svg>';
const brandMark = (cls = '') => `<h1 class="brand${cls ? ' ' + cls : ''}">${BRAND_SPARK}<span class="lock"><span class="wm">رفيق</span><span class="wm-en">rafeeq</span></span></h1>`;
const S = { cat: null, view: null, t0: 0, route: null, ui: { logView: 'day', slot: 'top', manualOpen: false, mH: '', mM: '', mSubj: '', mDay: '0', edit: null, del: '', ask: false, draft: '', msg: '', people: null, q: '', profile: null, bk: '', bkShow: false, rs: '', rsSure: false, bkMsg: '', authMode: 'login', err: '', pw: {}, groups: null, group: null, join: null, gmsg: '', recovery: null, forgot: false, rcNew: '', taskForm: false, info: '', quiz: null, qtext: '', qtitle: '', qcount: 8 } };

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ar = n => Number(n).toLocaleString('ar-EG');
const hoursText = ms => {
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), r = m % 60;
  if (h === 0) return `${ar(r)} دقيقة`;
  return r === 0 ? `${ar(h)} ساعة` : `${ar(h)} ساعة و${ar(r)} دقيقة`;
};
const clock = ms => { const s = Math.floor(ms / 1000); return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(v => String(v).padStart(2, '0')).join(':'); };
const dayName = k => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('ar-EG', { weekday: 'long', timeZone: 'UTC' }); };
const hm = (ms, tz) => new Date(ms).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz });
const noSubj = 'من غير موضوع';
const subjName = n => n || noSubj;

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  let j = {};
  try { j = await r.json(); } catch {}
  const sn = typeof j.now === 'number' ? j.now : j.view && typeof j.view.now === 'number' ? j.view.now : null;
  if (sn !== null) S.skew = sn - Date.now();
  if (!r.ok) { const e = new Error(j.error || 'حصلت مشكلة. جرب تاني.'); e.status = r.status; throw e; }
  return j;
}
let duaT;
function showDua() {
  document.querySelector('.dua')?.remove(); clearTimeout(duaT);
  const t = document.createElement('div'); t.className = 'dua'; t.setAttribute('role', 'status');
  t.textContent = 'اللهم إني أسألك فهم النبيين، وحفظ المرسلين، والملائكة المقربين، اللهم اجعل ألسنتنا عامرة بذكرك، وقلوبنا بخشيتك، وأسرارنا بطاعتك، إنك على كل شيء قدير';
  t.addEventListener('click', () => { t.remove(); clearTimeout(duaT); });
  document.body.appendChild(t); duaT = setTimeout(() => t.remove(), 20000);
}
let toastT;
function toast(msg, err) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; t.setAttribute('role', 'status');
  document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 4000);
}
function setView(v) { S.view = v; S.t0 = Date.now(); }
async function act(url, body, { msg } = {}) {
  try {
    const r = await api('POST', url, body || {});
    setView(r.view);
    if (r.message) toast(r.message);
    if (msg) toast(msg);
    render();
    return r;
  } catch (e) {
    if (e.status === 401) { S.view = null; return go('/'); }
    toast(e.message, true);
  }
}

// ---------- character drawing (ported from the original page) ----------
const INK = '#251f21';
const hexOf = (list, v) => (list.find(x => x.value === v) || list[0]).hex;
const clothById = id => S.cat.clothes.find(c => c.id === id);
let charSeq = 0;
function character(equip, look) {
  const L = S.cat.lookOptions;
  const SKIN = hexOf(L.skin, look.skin), HAIR = hexOf(L.hairColor, look.hairColor);
  const sx = look.build === 'slim' ? 0.88 : look.build === 'broad' ? 1.16 : 1;
  const get = s => (equip[s] ? clothById(equip[s]) : undefined);
  const top = get('top'), bottom = get('bottom'), head = get('head'), face = get('face'), feet = get('feet'), neck = get('neck');
  const hand = get('hand'), back = get('back');
  const uid = 'ch' + (++charSeq);
  const topColor = top?.color ?? '#cfd6d3';
  const longSleeve = top?.design === 'hoodie' || top?.design === 'coat';
  const accent = top?.accent ?? '#585254';
  const bottomColor = bottom?.color ?? '#585254';
  const short = bottom?.design === 'short';
  const legBottom = short ? 49 : 54;
  const shade = (hex, k) => {
    const h = String(hex).replace('#', '');
    if (h.length !== 6) return hex;
    const n = parseInt(h, 16);
    const cl = v => Math.max(0, Math.min(255, Math.round(v)));
    const r = cl(((n >> 16) & 255) * k), g = cl(((n >> 8) & 255) * k), b = cl((n & 255) * k);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  };
  const light = shade(topColor, 1.16), dark = shade(topColor, 0.72);
  const bLight = shade(bottomColor, 1.14), bDark = shade(bottomColor, 0.7);
  const skinDark = shade(SKIN, 0.86), skinLight = shade(SKIN, 1.1);
  const hairLight = shade(HAIR, 1.45);
  let s = `<defs>
    <linearGradient id="${uid}s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${skinLight}"/><stop offset="1" stop-color="${skinDark}"/></linearGradient>
    <linearGradient id="${uid}t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient>
    <linearGradient id="${uid}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bLight}"/><stop offset="1" stop-color="${bDark}"/></linearGradient>
    <linearGradient id="${uid}h" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="${hairLight}"/><stop offset="1" stop-color="${HAIR}"/></linearGradient>
    <radialGradient id="${uid}g" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>`;
  s += `<ellipse cx="20" cy="59.5" rx="11.5" ry="2.4" fill="#000" opacity=".14"/>`;
  s += `<g stroke-linejoin="round" stroke-linecap="round"><g transform="translate(20 0) scale(${sx} 1) translate(-20 0)">`;
  // ---- back layer
  if (back?.design === 'cape') s += `<path d="M12.5 27 C8 38 4 50 4.5 60 L35.5 60 C36 50 32 38 27.5 27Z" fill="${back.color}" stroke="#00000055" stroke-width=".6"/><path d="M13 30 C10 42 8 50 8.5 58" fill="none" stroke="#ffffff40" stroke-width="1"/>`;
  if (back?.design === 'wings') s += `<g fill="${back.color}" stroke="#00000044" stroke-width=".6"><path d="M14 29 C5 22 0 31 4 39 C0 42 3 49 10 47 C13 46 15 38 15 33Z"/><path d="M26 29 C35 22 40 31 36 39 C40 42 37 49 30 47 C27 46 25 38 25 33Z"/></g><path d="M11 33 C7 36 6 41 8 45M29 33 C33 36 34 41 32 45" fill="none" stroke="#00000033" stroke-width=".8"/>`;
  if (back?.design === 'bag') s += `<path d="M5.5 30 h8 a2 2 0 0 1 2 2 v11 a2 2 0 0 1-2 2 h-8 a2 2 0 0 1-2-2 V32 a2 2 0 0 1 2-2Z" fill="${back.color}" stroke="#00000055" stroke-width=".7"/><path d="M7 30 C7 24.5 12 24.5 12 30" fill="none" stroke="#00000066" stroke-width="1.1"/>`;
  // ---- legs + shoes
  s += `<path d="M14 43 h5.4 V${legBottom} h-5.4Z" fill="url(#${uid}b)" stroke="#00000044" stroke-width=".7"/>`;
  s += `<path d="M20.6 43 h5.4 V${legBottom} h-5.4Z" fill="url(#${uid}b)" stroke="#00000044" stroke-width=".7"/>`;
  s += `<path d="M16.6 44 V${legBottom - 1}M23.4 44 V${legBottom - 1}" stroke="#00000022" stroke-width=".7"/>`;
  if (short) s += `<path d="M15 48.4 h4.2 v4.4 h-4.2ZM20.8 48.4 h4.2 v4.4 h-4.2Z" fill="${SKIN}" stroke="#00000033" stroke-width=".5"/>`;
  const shoeColor = feet?.color ?? SKIN;
  s += `<g><path d="M11.6 53 h8.2 v3.6 a1.6 1.6 0 0 1-1.6 1.6 h-5 a1.6 1.6 0 0 1-1.6-1.6Z" fill="${shoeColor}" stroke="#00000055" stroke-width=".7"/><path d="M20.2 53 h8.2 v3.6 a1.6 1.6 0 0 1-1.6 1.6 h-5 a1.6 1.6 0 0 1-1.6-1.6Z" fill="${shoeColor}" stroke="#00000055" stroke-width=".7"/><path d="M11.6 56.6 h8.2M20.2 56.6 h8.2" stroke="#00000055" stroke-width=".9"/><path d="M13 54 h3" stroke="#ffffff66" stroke-width=".9"/></g>`;
  // ---- arms
  const armLen = longSleeve ? 15 : 8;
  s += `<path d="M12.4 29.5 C9.6 30 8 31.6 7.6 34 V${29.5 + armLen} a2 2 0 0 0 2 2 h1.4 a2 2 0 0 0 2-2Z" fill="url(#${uid}t)" stroke="#00000044" stroke-width=".7"/>`;
  s += `<path d="M27.6 29.5 C30.4 30 32 31.6 32.4 34 V${29.5 + armLen} a2 2 0 0 0-2 2 h-1.4 a2 2 0 0 0-2-2Z" fill="url(#${uid}t)" stroke="#00000044" stroke-width=".7"/>`;
  if (!longSleeve) s += `<path d="M8.6 ${36} h3.6 v4.6 a1.8 1.8 0 0 1-3.6 0Z" fill="${SKIN}" stroke="#00000033" stroke-width=".6"/><path d="M27.8 ${36} h3.6 v4.6 a1.8 1.8 0 0 1-3.6 0Z" fill="${SKIN}" stroke="#00000033" stroke-width=".6"/>`;
  // ---- torso
  s += `<path d="M14 27.4 C11.4 27.6 10.2 29.4 10.2 32.4 V42.4 C10.2 45 11.8 46.4 14.4 46.4 H25.6 C28.2 46.4 29.8 45 29.8 42.4 V32.4 C29.8 29.4 28.6 27.6 26 27.4Z" fill="url(#${uid}t)" stroke="#00000055" stroke-width=".8"/>`;
  s += `<path d="M14 27.4 C11.4 27.6 10.2 29.4 10.2 32.4 V42.4 C10.2 45 11.8 46.4 14.4 46.4 H25.6 C28.2 46.4 29.8 45 29.8 42.4 V32.4 C29.8 29.4 28.6 27.6 26 27.4Z" fill="url(#${uid}g)"/>`;
  const d = top?.design;
  if (d === 'stripes') s += [31, 34.5, 38, 41.5].map(y => `<rect x="10.6" y="${y}" width="18.8" height="2.1" fill="${accent}" opacity=".95"/>`).join('');
  if (d === 'star') s += `<polygon points="20,30.5 21.7,34.4 25.9,34.8 22.7,37.6 23.6,41.7 20,39.5 16.4,41.7 17.3,37.6 14.1,34.8 18.3,34.4" fill="${accent}"/>`;
  if (d === 'heart') s += `<path d="M20 42 C12.6 36.6 14.8 31 18.1 32.7 C19.2 33.2 20 34.2 20 34.2 C20 34.2 20.8 33.2 21.9 32.7 C25.2 31 27.4 36.6 20 42Z" fill="${accent}"/>`;
  if (d === 'cross') s += `<path d="M18.2 31.2 H21.8 V34.6 H25.2 V38.2 H21.8 V41.6 H18.2 V38.2 H14.8 V34.6 H18.2Z" fill="${accent}"/>`;
  if (d === 'pocket') s += `<path d="M14.4 32.4 h6.4 v6 a1 1 0 0 1-1 1 h-4.4 a1 1 0 0 1-1-1Z" fill="${accent}" stroke="#00000033" stroke-width=".5"/>`;
  if (d === 'jersey') s += `<path d="M16.6 27.6 h6.8 v18.8 h-6.8Z" fill="${accent}"/><text x="20" y="39.6" font-size="7" text-anchor="middle" fill="${topColor}" font-weight="700" font-family="system-ui,sans-serif">10</text>`;
  if (d === 'hoodie') s += `<path d="M13.6 28 C14.2 22.6 25.8 22.6 26.4 28 C23.6 31.2 16.4 31.2 13.6 28Z" fill="${accent}" stroke="#00000044" stroke-width=".6"/><path d="M15.6 38.4 h8.8 a1.6 1.6 0 0 1 1.6 1.6 v3.6 a1.6 1.6 0 0 1-1.6 1.6 h-8.8Z" fill="${accent}"/><path d="M17 29.6 v4M23 29.6 v4" stroke="#ffffff55" stroke-width=".8"/>`;
  if (d === 'coat') s += `<path d="M20 28 V46.4" stroke="${accent}" stroke-width=".9"/><path d="M20 28 L15.2 33.4 L20 36.6Z M20 28 L24.8 33.4 L20 36.6Z" fill="${topColor}" stroke="${accent}" stroke-width=".6"/><circle cx="21.9" cy="39.4" r=".85" fill="${accent}"/><circle cx="21.9" cy="43.4" r=".85" fill="${accent}"/>`;
  // folds
  s += `<path d="M12.4 40.6 C13.6 42 14.2 43.4 14.4 45M27.6 40.6 C26.4 42 25.8 43.4 25.6 45" fill="none" stroke="#00000026" stroke-width=".7"/>`;
  // collar
  s += `<path d="M16.6 27.6 C17.6 29.6 22.4 29.6 23.4 27.6" fill="none" stroke="#00000044" stroke-width=".8"/>`;
  // ---- hand accessories
  if (hand?.design === 'gloves') s += `<path d="M8.4 33.6 h4 v7 a2 2 0 0 1-4 0Z" fill="${hand.color}" stroke="#00000055" stroke-width=".6"/><path d="M27.6 33.6 h4 v7 a2 2 0 0 1-4 0Z" fill="${hand.color}" stroke="#00000055" stroke-width=".6"/>`;
  if (hand?.design === 'watch') s += `<path d="M28.4 34.4 h3.4 v2.8 h-3.4Z" fill="${hand.color}" stroke="#00000066" stroke-width=".6"/><circle cx="30.1" cy="35.8" r=".9" fill="#ffffff88"/>`;
  // ---- neck + head
  s += `<path d="M17.6 24.6 h4.8 v4.4 c0 1.4-4.8 1.4-4.8 0Z" fill="${skinDark}" stroke="#00000033" stroke-width=".5"/>`;
  if (neck && neck.design !== 'phones') s += `<path d="M15.4 27.2 C14.6 37.4 25.4 37.4 24.6 27.2" fill="none" stroke="#000000aa" stroke-width="1.1"/><circle cx="20" cy="38.4" r="2.3" fill="${neck.design === 'chain' ? '#e8c14a' : neck.design === 'medal' ? '#cdd3d6' : '#9a9497'}" stroke="#00000088" stroke-width=".7"/>`;
  s += `<ellipse cx="9.9" cy="17.4" rx="1.9" ry="2.5" fill="${skinDark}"/><ellipse cx="30.1" cy="17.4" rx="1.9" ry="2.5" fill="${skinDark}"/>`;
  s += `<ellipse cx="20" cy="16.2" rx="10.4" ry="11" fill="url(#${uid}s)" stroke="#00000055" stroke-width=".7"/>`;
  s += `<ellipse cx="20" cy="16.2" rx="10.4" ry="11" fill="url(#${uid}g)" opacity=".7"/>`;
  // face
  s += `<path d="M14.6 13.4 q2.2-1.5 4.4-.4M21 13 q2.2-1.1 4.4.4" fill="none" stroke="${shade(HAIR, 0.85)}" stroke-width="1.1"/>`;
  s += `<ellipse cx="16.6" cy="17" rx="2.2" ry="2.6" fill="#fff" opacity=".95"/><ellipse cx="23.4" cy="17" rx="2.2" ry="2.6" fill="#fff" opacity=".95"/>`;
  s += `<circle cx="16.8" cy="17.1" r="1.45" fill="#2b1f1c"/><circle cx="23.2" cy="17.1" r="1.45" fill="#2b1f1c"/>`;
  s += `<circle cx="16.35" cy="16.6" r=".55" fill="#fff"/><circle cx="22.75" cy="16.6" r=".55" fill="#fff"/>`;
  s += `<path d="M20 18.4 q.8 1.6 0 2.2" fill="none" stroke="${shade(SKIN, 0.78)}" stroke-width=".8"/>`;
  s += `<path d="M17.6 22 q2.4 2.2 4.8 0" fill="none" stroke="#7a3b34" stroke-width="1.1"/>`;
  s += `<ellipse cx="13.6" cy="20.6" rx="1.9" ry="1.2" fill="#e08a7a" opacity=".33"/><ellipse cx="26.4" cy="20.6" rx="1.9" ry="1.2" fill="#e08a7a" opacity=".33"/>`;
  if (look.beard !== 'none') s += `<path d="M11 18.4 C11.4 26.4 28.6 26.4 29 18.4 C27.4 23.2 25 24.6 20 24.6 C15 24.6 12.6 23.2 11 18.4Z" fill="${HAIR}" opacity="${look.beard === 'stubble' ? 0.3 : 0.92}"/>`;
  // hair
  const hs = look.hairStyle;
  const hairG = `url(#${uid}h)`;
  if (hs === 'short') s += `<path d="M9.6 15.6 C9.2 6 15 3.2 20 3.2 C25 3.2 30.8 6 30.4 15.6 C29.6 10.6 27 8.4 23.6 8 C25.2 9.6 25.6 10.6 25.8 12 C23.4 9.2 18.4 8.4 15.4 10.4 C13.4 11.8 12.4 13.4 12.2 15.6 C11.4 14.4 10.6 13 9.6 15.6Z" fill="${hairG}"/>`;
  if (hs === 'buzz') s += `<path d="M10.2 15 C10 7 15 4.4 20 4.4 C25 4.4 30 7 29.8 15 C28.6 11 26 9.2 23.4 8.8 C21.2 8.4 18.4 8.6 16.4 9.6 C13.8 10.8 12 12.6 10.2 15Z" fill="${HAIR}" opacity=".82"/>`;
  if (hs === 'spiky') s += `<path d="M9.8 15 L11.4 5.4 L14.6 9.8 L17.2 2.2 L20 8.2 L23.4 2.6 L25.6 9.6 L29.4 5.6 L30.2 15 C27 10.4 25 9.4 20 9.4 C15.6 9.4 12.6 10.6 9.8 15Z" fill="${hairG}"/>`;
  if (hs === 'curly') s += `<g fill="${hairG}">${[[11.4, 10.4, 4.2], [15.4, 6.4, 4.4], [20, 5, 4.6], [24.6, 6.4, 4.4], [28.6, 10.4, 4.2], [12, 14.6, 3.6], [28, 14.6, 3.6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`;
  if (hs === 'long') s += `<path d="M9.6 15.4 C9.2 6 15 3.2 20 3.2 C25 3.2 30.8 6 30.4 15.4 C29.6 10.4 27 8.2 23.6 7.8 C25.2 9.4 25.6 10.4 25.8 11.8 C23.4 9 18.4 8.2 15.4 10.2 C13.4 11.6 12.4 13.2 12.2 15.4Z" fill="${hairG}"/><path d="M10 14.6 C7.6 20 7.4 26 8.6 30.6 C10.4 30.8 12 30 12.8 28.6 C11.6 24 11.4 19 12 15.6Z" fill="${hairG}"/><path d="M30 14.6 C32.4 20 32.6 26 31.4 30.6 C29.6 30.8 28 30 27.2 28.6 C28.4 24 28.6 19 28 15.6Z" fill="${hairG}"/>`;
  if (hs !== 'bald' && hs !== 'buzz') s += `<path d="M13.4 9.6 C16 6.4 21.6 5.6 25.4 8" fill="none" stroke="${hairLight}" stroke-width=".9" opacity=".75"/>`;
  // glasses / cap / beanie / phones
  if (face?.design === 'glasses' || (!face && look.glasses)) s += `<g fill="none" stroke="#2b2527" stroke-width=".9"><ellipse cx="16.6" cy="17" rx="3.4" ry="3.6" fill="#ffffff22"/><ellipse cx="23.4" cy="17" rx="3.4" ry="3.6" fill="#ffffff22"/><path d="M19.9 16.6 h.2M13.2 16.4 l-2.4-.8M26.8 16.4 l2.4-.8"/></g>`;
  if (face?.design === 'sun') s += `<g fill="#1d1a1b" opacity=".92"><path d="M12.8 13.8 h7.6 a1.6 1.6 0 0 1 0 3.2 h-7.6 a1.6 1.6 0 0 1 0-3.2Z"/><path d="M20.6 13.8 h6.6 a1.6 1.6 0 0 1 0 3.2 h-6.6Z"/><path d="M20 14.6 h.9" stroke="#1d1a1b" stroke-width="1.2"/></g><path d="M13.6 14.6 q1.6-1 3.2 0" fill="none" stroke="#ffffff55" stroke-width=".7"/>`;
  if (head?.design === 'cap') s += `<path d="M9.4 12.6 C9.4 3 30.6 3 30.6 12.6 C27 10.4 13 10.4 9.4 12.6Z" fill="${head.color}" stroke="#00000055" stroke-width=".7"/><path d="M9.6 12.4 C6.4 12.8 4.6 14.6 5 16.6 C8.6 16 12 14.6 13.4 13.2Z" fill="${shade(head.color, 0.85)}" stroke="#00000055" stroke-width=".7"/><path d="M12 8.4 C16 5.4 24 5.4 28 8.4" fill="none" stroke="#ffffff55" stroke-width=".9"/>`;
  if (head?.design === 'beanie') s += `<path d="M9.4 12 C9.4 2.4 30.6 2.4 30.6 12 C27 9.6 13 9.6 9.4 12Z" fill="${head.color}" stroke="#00000055" stroke-width=".7"/><path d="M9 10.4 h22 a2 2 0 0 1 0 4 H9 a2 2 0 0 1 0-4Z" fill="${shade(head.color, 0.9)}" stroke="#00000055" stroke-width=".6"/><circle cx="20" cy="2.6" r="2.4" fill="#f4f1ea" stroke="#00000033" stroke-width=".5"/>`;
  if (neck?.design === 'phones') s += `<path d="M8.4 17.6 C8.4 3.6 31.6 3.6 31.6 17.6" fill="none" stroke="${neck.color}" stroke-width="2.1"/><path d="M4.6 14.6 h5.2 v8.4 a2.6 2.6 0 0 1-5.2 0Z" fill="${neck.color}" stroke="#00000066" stroke-width=".6"/><path d="M30.2 14.6 h5.2 v8.4 a2.6 2.6 0 0 1-5.2 0Z" fill="${neck.color}" stroke="#00000066" stroke-width=".6"/>`;
  return s + '</g></g>';
}

const pic = (p, w = 44) => p.photoV ? `<img class="pimg" src="/api/photo/${encodeURIComponent(p.username)}?v=${p.photoV}" alt="" width="${w}" height="${w}" style="width:${w}px;height:${w}px">` : avatar(p.equip, p.look, w);
const avatar = (equip, look, w = 120) => `<svg viewBox="-8 -8 56 76" role="img" aria-label="شكل الشخصية" style="width:${w}px;height:auto">${character(equip, look)}</svg>`;
const clothPreview = (c, look) => `<svg viewBox="-6 -6 52 70" role="img" aria-label="${esc(c.name)}" style="width:100%;max-width:92px;height:auto;display:block;margin:0 auto">${character({ [c.slot]: c.id }, look)}</svg>`;
function room(owned, equip, look) {
  const has = id => owned.includes(id);
  let s = `<svg viewBox="0 0 300 200" role="img" aria-label="أوضة الشخصية" style="width:100%;height:auto;display:block;border-radius:12px;background:#f4efec">`;
  s += `<rect x="0" y="0" width="300" height="140" fill="#f4efec"/><rect x="0" y="140" width="300" height="60" fill="#d9c9bd"/><rect x="120" y="22" width="60" height="50" rx="3" fill="#cfe3ee" stroke="#585254" stroke-width="2"/><line x1="150" y1="22" x2="150" y2="72" stroke="#585254" stroke-width="2"/>`;
  if (has('curtain')) s += `<rect x="112" y="18" width="14" height="62" fill="#73a89a"/><rect x="174" y="18" width="14" height="62" fill="#73a89a"/>`;
  if (has('rug')) s += `<ellipse cx="150" cy="178" rx="70" ry="14" fill="#73a89a" opacity="0.75"/>`;
  if (has('closet')) s += `<g><rect x="6" y="50" width="50" height="92" fill="#a98467" stroke="#251f21" stroke-width="1.5"/><line x1="31" y1="50" x2="31" y2="142" stroke="#251f21"/><circle cx="27" cy="96" r="2" fill="#251f21"/><circle cx="35" cy="96" r="2" fill="#251f21"/></g>`;
  if (has('shelf')) s += `<g><rect x="196" y="40" width="50" height="5" fill="#a98467"/><rect x="200" y="28" width="6" height="12" fill="#ed313e"/><rect x="207" y="26" width="6" height="14" fill="#73a89a"/><rect x="214" y="30" width="6" height="10" fill="#585254"/><rect x="221" y="27" width="6" height="13" fill="#e0b84f"/></g>`;
  if (has('bed')) s += `<g><rect x="196" y="112" width="98" height="46" rx="4" fill="#7d93b8" stroke="#251f21" stroke-width="1.5"/><rect x="196" y="100" width="12" height="62" fill="#a98467"/>${has('pillow') ? '<rect x="210" y="114" width="26" height="14" rx="5" fill="#fff" stroke="#585254"/>' : ''}</g>`;
  if (has('desk')) s += `<g><rect x="62" y="108" width="84" height="8" fill="#a98467" stroke="#251f21"/><rect x="66" y="116" width="6" height="40" fill="#a98467"/><rect x="136" y="116" width="6" height="40" fill="#a98467"/>${has('pc') ? '<g><rect x="84" y="84" width="40" height="24" rx="2" fill="#251f21"/><rect x="88" y="88" width="32" height="16" fill="#9ed0e6"/></g>' : ''}${has('lamp') ? '<g><rect x="130" y="92" width="3" height="16" fill="#251f21"/><path d="M122 92 L141 92 L135 80 L128 80 Z" fill="#e0b84f"/></g>' : ''}</g>`;
  if (has('plant')) s += `<g><rect x="262" y="164" width="18" height="18" fill="#c46a4a"/><path d="M271 164 C255 148 262 138 271 150 C280 138 287 148 271 164Z" fill="#4c8a5b"/></g>`;
  s += `<g transform="translate(92,106) scale(1.4)">${character(equip, look)}</g></svg>`;
  return s;
}

// ---------- shared pieces ----------
const infoBtn = k => `<button class="infobtn" type="button" data-action="info" data-k="${k}" aria-expanded="${S.ui.info === k}" aria-label="معلومات">i</button>`;
const infoNote = (k, txt) => (S.ui.info === k ? `<p class="note">${txt}</p>` : '');
// Inline SVG art so nothing depends on an emoji font on the device.
const FOOD_ICON = {
  bread: '<path d="M4 12c0-3 2.2-5 8-5s8 2 8 5c0 1.3-.9 2.1-2 2.1v4.4a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4.4c-1.1 0-2-.8-2-2.1Z" fill="#e8c07a" stroke="#8a5a2b" stroke-width="1.3"/><path d="M9 9.6l1 2.8M13.2 9.2l1 2.8" stroke="#8a5a2b" stroke-width="1.1"/>',
  juice: '<path d="M8 7h8l-1 12a2 2 0 0 1-2 1.8h-2A2 2 0 0 1 9 19L8 7Z" fill="#f6a13c" stroke="#b56a17" stroke-width="1.3"/><path d="M7.4 10.5h9.2" stroke="#b56a17" stroke-width="1.1"/><path d="M13 7V3.5" stroke="#b56a17" stroke-width="1.3"/>',
  foul: '<path d="M3.5 12h17c0 4-3.8 7-8.5 7s-8.5-3-8.5-7Z" fill="#b07a4e" stroke="#6f4a2a" stroke-width="1.3"/><circle cx="9" cy="10" r="1.6" fill="#7d4f2c"/><circle cx="13" cy="9.4" r="1.6" fill="#7d4f2c"/><circle cx="16" cy="10.4" r="1.4" fill="#7d4f2c"/>',
  falafel: '<circle cx="9" cy="14" r="4" fill="#c98b3f" stroke="#7d4f1f" stroke-width="1.3"/><circle cx="15.4" cy="13.2" r="3.4" fill="#d59a4c" stroke="#7d4f1f" stroke-width="1.2"/><circle cx="12.4" cy="8.6" r="3" fill="#c98b3f" stroke="#7d4f1f" stroke-width="1.2"/>',
  fruit: '<path d="M12 8c3 0 5 2.2 5 5.2 0 3.4-2.6 6.3-5 6.3s-5-2.9-5-6.3C7 10.2 9 8 12 8Z" fill="#d9434e" stroke="#8f2029" stroke-width="1.3"/><path d="M12 8c0-2 1-3.2 3-3.6" stroke="#4c8a5b" stroke-width="1.4"/><path d="M14.5 5.2c1.8-.8 3 .2 3.2 1.8-1.8.8-3-.2-3.2-1.8Z" fill="#4c8a5b"/>',
  eggs: '<ellipse cx="12" cy="13.5" rx="8" ry="6" fill="#fffdf6" stroke="#d8cfae" stroke-width="1.3"/><circle cx="12" cy="13.2" r="3" fill="#f5c24a" stroke="#c9971f" stroke-width="1.2"/>',
  sweet: '<path d="M5 19h14v-6H5v6Z" fill="#f0d5a8" stroke="#a9834a" stroke-width="1.3"/><path d="M5 13c1.6 0 1.6-1.6 3.2-1.6S9.8 13 11.4 13s1.6-1.6 3.2-1.6S16.2 13 17.8 13s1.6-1.6 1.6-1.6V9H5v4Z" fill="#ee9db8" stroke="#b5637d" stroke-width="1.2"/><circle cx="12" cy="6.4" r="1.6" fill="#d9434e"/>',
  soup: '<path d="M4 12h16c0 4-3.6 6.8-8 6.8S4 16 4 12Z" fill="#e8e2d6" stroke="#8d8478" stroke-width="1.3"/><path d="M9 8.5c0-1.4 1.2-1.8 1.2-3M13.4 8.5c0-1.4 1.2-1.8 1.2-3" stroke="#b9b1a3" stroke-width="1.3"/>',
  molokhia: '<path d="M4.5 11h15v3.5c0 2.4-3.4 4.2-7.5 4.2S4.5 16.9 4.5 14.5V11Z" fill="#3f7a45" stroke="#28522c" stroke-width="1.3"/><path d="M7 11c1.4-2.4 3-3.6 5-3.6s3.6 1.2 5 3.6" fill="#4c8a5b" stroke="#28522c" stroke-width="1.2"/>',
  koshary: '<path d="M4 11.5h16c0 4.2-3.6 7.2-8 7.2s-8-3-8-7.2Z" fill="#e7d6b4" stroke="#9a8355" stroke-width="1.3"/><circle cx="9" cy="13.6" r="1.2" fill="#b8593a"/><circle cx="13" cy="14.4" r="1.2" fill="#b8593a"/><circle cx="15.6" cy="12.8" r="1.1" fill="#b8593a"/><circle cx="11" cy="11.9" r="1.1" fill="#d9a441"/>',
  chicken: '<path d="M14.6 4.4a4.6 4.6 0 0 1 3 7.9l-2.3 2.3 1.3 1.3a1.6 1.6 0 0 1-2.3 2.3l-1.3-1.3-2.3 2.3a4.6 4.6 0 1 1-3-7.9l6.9-6.9Z" fill="#d99a5b" stroke="#8a5a2b" stroke-width="1.3"/><circle cx="8.6" cy="15.4" r="1.2" fill="#f0d5b0"/>',
  fish: '<path d="M3.5 12c3-4 6.4-5.4 10-4 2.2.9 4 2.2 6 4-2 1.8-3.8 3.1-6 4-3.6 1.4-7 0-10-4Z" fill="#9ec6e0" stroke="#4a7c9b" stroke-width="1.3"/><circle cx="8.4" cy="11.2" r="1.1" fill="#25404f"/>',
  pizza: '<path d="M12 3.5 20 19H4L12 3.5Z" fill="#f2cf7a" stroke="#b58a2c" stroke-width="1.3"/><path d="M7.4 15.4h9.2" stroke="#b58a2c" stroke-width="1.1"/><circle cx="10.6" cy="12" r="1.3" fill="#d9434e"/><circle cx="13.8" cy="14" r="1.3" fill="#d9434e"/>',
  meat: '<path d="M6 8.5C6 6 8.4 4.5 11 5c2.4.5 3.4 2 5.6 2.6 2 .6 3.4 2 3.4 4.2 0 3.6-3.4 6.7-7.6 6.7C7.8 18.5 6 15 6 11.6V8.5Z" fill="#a8553f" stroke="#6d2c1e" stroke-width="1.3"/><path d="M9.6 9.4c1.2-1 2.6-1.2 3.8-.6" stroke="#e0b3a3" stroke-width="1.2"/>',
};
const SVG_PERSON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.4"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/></svg>';
const SVG_LOCK = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="vertical-align:-1px"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>';
const SVG_CHECK = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-1px"><path d="M4.5 12.5l4.5 4.5L19.5 6.5"/></svg>';
const dotLive = '<span class="dotlive" aria-hidden="true"></span>';
const priceTag = (price, ok) => `<span class="tag${ok ? '' : ' lock'}">${ar(price)} دولار${ok ? '' : ' ' + SVG_LOCK}</span>`;
const choices = (label, key, opts, cur) => `<label class="f">${label}</label><div class="choices">${opts.map(o => `<button type="button" data-action="look" data-k="${key}" data-v="${esc(o.value)}" aria-pressed="${cur === o.value}">${esc(o.label)}</button>`).join('')}</div>`;
const row = (name, detail, val, on) => `<div class="row"><div class="main"><b>${esc(name)}</b>${detail ? `<span class="note">${esc(detail)}</span>` : ''}</div><div class="val${on ? ' on' : ''}">${esc(val)}</div></div>`;
function logHtml(v) {
  const U = S.ui;
  const seg = `<div class="seg" role="group" aria-label="نوع السجل"><button data-action="logview" data-v="day" aria-pressed="${U.logView === 'day'}">سجل يومي</button><button data-action="logview" data-v="week" aria-pressed="${U.logView === 'week'}">سجل أسبوعي</button></div>`;
  if (!v.days.length) return seg + '<p class="note">لسه مفيش مذاكرة متسجلة.</p>';
  const subj = d => d.subjects.length ? d.subjects.map(s => `${subjName(s.name)} (${hoursText(s.ms)})`).join('، ') : '';
  let body;
  if (U.logView === 'day') {
    body = v.days.map(d => row(`${dayName(d.day)} ${d.day}${d.day === v.today ? ' (النهارده)' : ''}`, `${ar(Math.floor(d.ms / 60000))} دولار${subj(d) ? ' · ' + subj(d) : ''}`, hoursText(d.ms), d.day === v.today)).join('');
  } else {
    body = v.weeks.map(w => `<div>${row(`أسبوع ${w.start} لـ ${w.end}${w.start === v.week.start ? ' (الأسبوع ده)' : ''}`, `${ar(w.pct)}٪ من هدف ${ar(v.wtarget)} ساعة · ${w.days.length === 1 ? 'يوم واحد' : w.days.length === 2 ? 'يومين' : `${ar(w.days.length)} ${w.days.length <= 10 ? 'أيام' : 'يوم'}`}`, hoursText(w.ms), w.start === v.week.start)}<div class="wdays">${w.days.map(d => `<div class="wday"><b>${dayName(d.day)} ${d.day.slice(5)}</b> · ${hoursText(d.ms)}<span>${d.subjects.length ? esc(subj(d)) : 'مفيش تفاصيل مواضيع'}</span></div>`).join('')}</div></div>`).join('');
  }
  return seg + body + `<p class="note">إجمالي كل المذاكرة: ${hoursText(v.allMs)}. كل يوم وكل جلسة وكل موضوع بيفضلوا متسجلين ومبيتمسحوش. نسبة الأسابيع القديمة محسوبة على هدف الأسبوع الحالي.</p>`;
}
const petBlock = v => {
  const p = v.pet, T = S.cat.FOOD_TARGET;
  return `<div class="bar hp" role="progressbar" aria-label="صحة الشخصية" aria-valuenow="${p.health}" aria-valuemin="0" aria-valuemax="100"><div style="width:${p.health}%"></div></div>
  <div class="mini"><span>صحة ${ar(p.health)}/١٠٠</span><span>${p.fedToday ? 'شبعت النهاردة' : `أكل ${ar(p.foodToday)}/${ar(T)}`}</span></div>
  ${p.strikes >= 1 ? '<div class="callout danger"><b>الشخصية جعانة!</b>كلّمها النهاردة.</div>' : ''}
  ${p.resets > 0 && p.lastReset === v.today ? '<div class="callout danger"><b>الشخصية ماتت</b>وبدأت من صفر.</div>' : ''}`;
};
const moneyLines = v => `كسبت ${ar(v.earned)} دولار · صرفت ${ar(v.spent.total)} دولار (أثاث ولبس ${ar(v.spent.shop)}، أكل ${ar(v.spent.food)}${v.spent.death > 0 ? `، راحوا بسبب موت الشخصية ${ar(v.spent.death)}` : ''}).`;

// ---------- pages ----------
const GPT_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.6l1.9 5.5 5.5 1.9-5.5 1.9L12 17.4l-1.9-5.5L4.6 10l5.5-1.9z"/><path d="M18.6 15.6l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>';
const QUIZ_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4"/></svg>';
const TASK_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 6h10M9.5 12h10M9.5 18h10"/><path d="M4 6.2l1.3 1.3L7.8 4.9"/><path d="M4 12.2l1.3 1.3 2.5-2.6"/><path d="M4 18.2l1.3 1.3 2.5-2.6"/></svg>';
const CHECK_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>';
function shell(inner, active) {
  const v = S.view;
  const tabs = v ? [['/', 'المذاكرة'], ['/character', 'الشخصية'], ['/log', 'السجل'], ['/groups', 'الجروبات'], ['/friends', 'الأصدقاء'], ['/account', 'حسابي']] : [['/', 'دخول']];
  if (v && v.user && v.user.admin) tabs.push(['/admin', 'الإدارة']);
  return `<header class="top">${brandMark()}${v ? `<span class="chip">معايا <span class="js-balance">${ar(v.balance)}</span> دولار</span>` : ''}</header>${inner}<nav class="tabs" aria-label="التنقل"><div class="in">${tabs.map(([p, l]) => `<a href="${p}" data-link ${active === p ? 'aria-current="page"' : ''}>${p === '/friends' ? `<span class="ni"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.4"/><path d="M17 14.4c2.3 0 4 1.6 4 4.1"/></svg><i class="badge" id="msgbadge"${S.unread ? '' : ' hidden'}>${ar(S.unread || 0)}</i></span>` : ''}${l}</a>`).join('')}</div></nav>${v ? `<div class="fabs"><a class="fab" href="/tasks" data-link aria-label="قائمة المهام" title="المهام">${TASK_SVG}<b>TODO</b></a><a class="fab fab-quiz" href="/quiz" data-link aria-label="الكويز" title="الكويز">${QUIZ_SVG}<b>QUIZ</b></a><a class="fab" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer" aria-label="افتح شات جي بي تي في تاب جديد" title="شات جي بي تي">${GPT_SVG}<b>GPT</b></a></div>` : ''}`;
}
function recoveryScreen() {
  return `<div class="auth"><h1>احفظ كود الاسترجاع</h1><section class="card"><p>الكود ده هو الطريقة الوحيدة لو نسيت الباسورد. هيظهرلك مرة واحدة بس. اكتبه أو صوّر الشاشة واحتفظ بيه في مكان آمن.</p>
  <div class="money" style="margin:12px 0"><b dir="ltr" style="font-size:26px;letter-spacing:.06em">${esc(S.ui.recovery)}</b></div>
  <div class="actions"><button class="small" data-action="copyrc">انسخ الكود</button></div>
  <div class="callout danger"><b>مهم</b>أي حد معاه الكود ده والاسم بتاعك يقدر يغيّر الباسورد. متبعتهوش لحد.</div>
  <div class="actions"><button class="primary big" data-action="rcdone">حفظته، كمّل</button></div></section></div>`;
}
function authPage() {
  if (S.ui.recovery) return recoveryScreen();
  const U = S.ui, reg = U.authMode === 'register';
  if (U.forgot) return `<div class="auth"><h1>نسيت الباسورد</h1><section class="card"><form data-form="recover">
    <label class="f" for="ru">اسم المستخدم</label><input id="ru" class="ltr" type="text" name="username" autocapitalize="none" required>
    <label class="f" for="rc">كود الاسترجاع (اللي اتعرضلك وقت عمل الحساب)</label><input id="rc" class="ltr" type="text" name="code" autocapitalize="characters" required>
    <label class="f" for="rp">الباسورد الجديد (٨ حروف على الأقل)</label><input id="rp" class="ltr" type="password" name="newPassword" autocomplete="new-password" required>
    ${U.err ? `<div class="callout err" role="alert">${esc(U.err)}</div>` : ''}
    <div class="actions"><button class="primary big" type="submit">غيّر الباسورد</button><button class="ghost" type="button" data-action="noforgot">رجوع</button></div></form></section></div>`;
  return `<div class="auth">${brandMark('brand-lg')}<p class="note" style="text-align:center">اعمل حساب وذاكر، والبيانات بتفضل معاك على أي موبايل.</p>
  <section class="card"><div class="seg"><button data-action="authmode" data-v="login" aria-pressed="${!reg}">دخول</button><button data-action="authmode" data-v="register" aria-pressed="${reg}">حساب جديد</button></div>
  <form data-form="auth">
    <label class="f" for="u">اسم المستخدم (إنجليزي)</label><input id="u" class="ltr" type="text" name="username" autocomplete="username" autocapitalize="none" required>
    ${reg ? `<label class="f" for="dn">الاسم اللي هيظهر للناس</label><input id="dn" type="text" name="displayName" maxlength="30" autocomplete="nickname">` : ''}
    <label class="f" for="p">الباسورد ${reg ? '(٨ حروف على الأقل)' : ''}</label><input id="p" class="ltr" type="password" name="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required>
    ${U.err ? `<div class="callout err" role="alert">${esc(U.err)}</div>` : ''}
    <div class="actions"><button class="primary big" type="submit">${reg ? 'اعمل الحساب' : 'ادخل'}</button></div>
  </form>
  ${reg ? `<div class="callout public"><b>الملف بتاعك عام</b>أي حد معاه لينك ملفك أو بيدوّر باسمك يقدر يفتحه ويشوف ساعات مذاكرتك والمواضيع والأيام والسجل والشخصية والفلوس. الباسورد والإعدادات بس خاصة بيك. هتاخد كود استرجاع مرة واحدة بعد ما تعمل الحساب، احفظه عشان لو نسيت الباسورد.</div>` : `<p class="note" style="text-align:center"><a href="#" data-action="forgot">نسيت الباسورد؟</a></p>`}
  </section></div>`;
}
// ---------- study streak ----------
const STREAK_NAMES = ['بداية', 'ذهبي', 'ناري', 'بنفسجي', 'جليدي', 'بلاتيني', 'أسطوري'];
const STREAK_MAX = 6;
const streakTierOf = st => Math.max(0, Math.min(STREAK_MAX, Number(st && st.tier) || 0));
// Western digits on purpose: Arabic-Indic zero reads like a stray diamond on some phones.
const streakNum = n => String(Math.max(0, Math.trunc(Number(n) || 0)));
const STREAK_FLAME = '<span class="flame" aria-hidden="true"><svg viewBox="0 0 48 64"><path class="fo" d="M24 3c6 10 15 14 15 25 0 12-7 21-15 21S9 40 9 28C9 18 16 14 20 5c1 5 2 8 4 10 2-4 2-8 0-12z"/><path class="fi" d="M24 27c3 5 7 7 7 13 0 6-3 10-7 10s-7-4-7-10c0-5 4-8 7-13z"/></svg></span>';
const STREAK_CROWN = '<span class="crown" aria-hidden="true"><svg viewBox="0 0 26 14"><path d="M1.5 12.5 L2.8 3 L7.6 7.6 L13 1 L18.4 7.6 L23.2 3 L24.5 12.5 Z"/></svg></span>';
const STREAK_CHEV = '<svg class="chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
function streakRow(st, open) {
  const t = streakTierOf(st);
  const n = Number(st && st.current) || 0;
  return `<button class="streakbar t${t}" data-action="streaktoggle" aria-expanded="${open ? 'true' : 'false'}" aria-label="سلسلة المذاكرة: ${streakNum(n)} يوم">
    ${STREAK_FLAME}${t >= STREAK_MAX ? STREAK_CROWN : ''}<b class="snum">${streakNum(n)}</b><span class="stier">${STREAK_NAMES[t]}</span>${STREAK_CHEV}</button>`;
}
function streakDetail(st) {
  const t = streakTierOf(st);
  const best = Number(st && st.best) || 0;
  const line = st && st.todayReached
    ? `<span class="sok">${CHECK_SVG}هدف النهاردة اتحقق</span>`
    : st && st.atRisk
      ? '<span class="swarn">لسه محققتش هدف النهاردة، كمّل قبل ما اليوم يخلص</span>'
      : '<span class="snote">حقّق هدف النهاردة وابدأ سلسلة جديدة</span>';
  const tiers = STREAK_NAMES.slice(1).map((nm, i) => `<span class="tchip t${i + 1}${t === i + 1 ? ' on' : ''}">${i === STREAK_MAX - 1 ? '٦٠+' : (i + 1) * 10} ${nm}</span>`).join('');
  return `<div class="streakdet">
    <div class="srow2"><span class="sbest">أطول سلسلة: <b>${streakNum(best)}</b></span>${line}</div>
    <p class="note">السلسلة بتزيد كل يوم توصل فيه لهدف اليوم (اليوم من ٥ الفجر لـ٥ الفجر). لو يوم عدّى من غير ما توصل للهدف، السلسلة بتبدأ من صفر. الشعلة بتتطور كل ١٠ أيام.</p>
    <div class="tiers">${tiers}</div>
  </div>`;
}
function streakBar(v, key) {
  const st = (v && v.streak) || { current: 0, best: 0, tier: 0 };
  const open = S.ui.streakOpen === (key || 'main');
  return `<div class="streakwrap t${streakTierOf(st)}">${streakRow(st, open)}${open ? streakDetail(st) : ''}</div>`;
}
function studyPage() {
  const v = S.view, U = S.ui;
  const run = v.running;
  const tz = v.tz;
  const sess = v.todaySessions || [];
  const manual = v.manual || [];
  const dayOpts = [0, 1, 2, 3, 4, 5, 6].map(i => `<button type="button" data-action="mday" data-v="${i}" aria-pressed="${U.mDay === String(i)}">${i === 0 ? 'النهارده' : i === 1 ? 'امبارح' : ar(i) + ' أيام فاتت'}</button>`).join('');
  return `${streakBar(v)}<section class="card"><h2>النهارده</h2>
    <div class="clock" id="clock" aria-live="off">${clock(v.todayMs)}</div>
    <p class="note"><span id="runstate">${run ? 'العداد شغال' : 'العداد واقف'}</span>. اليوم بيبدأ ٥ الفجر وبيتصفر ٥ الفجر اللي بعده.</p>
    <div class="actions">${!run ? (U.ask ? '' : '<button class="primary big" data-action="ask">ابدأ المذاكرة</button>') : '<button class="big" data-action="stop">وقّف</button>'}</div>
    ${!run && U.ask ? `<div><label class="f" for="subj">هتذاكر إيه؟</label><input id="subj" type="text" maxlength="60" data-model="draft" value="${esc(U.draft)}"><div class="actions"><button class="primary" data-action="start" data-with="1">ابدأ</button><button class="ghost" data-action="start">ابدأ من غير موضوع</button><button class="ghost" data-action="cancelask">إلغاء</button></div></div>` : ''}
    ${run ? `<p class="note">بتذاكر: <strong>${esc(subjName(run.subject))}</strong></p>` : ''}
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div id="dbar" style="width:0%"></div></div>
    <p class="note" id="dnote"></p></section>
  <section class="card"><h2>هدف اليوم</h2><div class="stepper"><button class="small" data-action="target" data-d="-0.5" ${v.target <= 0.5 ? 'disabled' : ''}>أقل</button><strong>${ar(v.target)} ساعة</strong><button class="small" data-action="target" data-d="0.5" ${v.target >= 16 ? 'disabled' : ''}>أكتر</button></div></section>
  <section class="card"><h2>هدف الأسبوع</h2><div class="stepper"><button class="small" data-action="wtarget" data-d="-1" ${v.wtarget <= 1 ? 'disabled' : ''}>أقل</button><strong>${ar(v.wtarget)} ساعة</strong><button class="small" data-action="wtarget" data-d="1" ${v.wtarget >= 100 ? 'disabled' : ''}>أكتر</button></div>
    <div class="pct"><strong id="wpct">٠٪</strong><span id="wtxt"></span></div><div class="bar big"><div id="wbar" style="width:0%"></div></div>
    <p class="note">الأسبوع بيبدأ السبت ٥ الفجر وبيخلص السبت اللي بعده ٥ الفجر. بدأ في ${v.week.start}.</p></section>
  <section class="card"><h2>جلسات النهارده</h2>${sess.length || run ? sess.map(x => row(subjName(x.subject), x.manual ? 'تسجيل يدوي' : `${hm(x.start, tz)} لحد ${hm(x.end, tz)}`, `${ar(Math.max(1, Math.round((x.end - x.start) / 60000)))} دقيقة`)).join('') + (run ? row(subjName(run.subject), `من ${hm(run.since, tz)} (شغال دلوقتي)`, 'شغال', true) : '') : '<p class="note">لسه مفيش جلسات النهارده.</p>'}</section>
  <section class="card"><h2>سجّل جلسة قديمة</h2>
    ${!U.manualOpen ? '<button data-action="mopen">سجّل جلسة قديمة</button>' : `<p class="note">${U.edit ? `بتعدل جلسة يوم ${esc(U.edit.day)}.` : 'للمذاكرة اللي ذاكرتها قبل ما تستخدم العداد. بتدخل في اليوم والدولارات والهدف زي أي جلسة.'}</p>
      <label class="f" for="mh">ساعات</label><input id="mh" type="text" inputmode="numeric" data-model="mH" value="${esc(U.mH)}">
      <label class="f" for="mm">دقايق</label><input id="mm" type="text" inputmode="numeric" data-model="mM" value="${esc(U.mM)}">
      <label class="f" for="ms">ذاكرت إيه؟ (مثلا: فارما، صفحات ١٠٠ لـ١٠٩)</label><input id="ms" type="text" maxlength="60" data-model="mSubj" value="${esc(U.mSubj)}">
      ${U.edit ? '' : `<label class="f">اليوم</label><div class="choices">${dayOpts}</div>`}
      <div class="actions"><button class="primary" data-action="msave">${U.edit ? 'احفظ التعديل' : 'سجّل'}</button><button class="ghost" data-action="mclose">قفل</button></div>`}
    ${manual.length ? `<p class="note">الجلسات اللي سجلتها يدوي:</p>${manual.map(m => `<div class="row"><div class="main"><b>${esc(subjName(m.subject))}</b><span class="note">${esc(m.day)} · ${hoursText(m.ms)}</span></div><div class="actions" style="margin:0"><button class="small" data-action="medit" data-id="${m.id}">عدّل</button><button class="small ${U.del === String(m.id) ? 'danger' : 'ghost'}" data-action="mdel" data-id="${m.id}">${U.del === String(m.id) ? 'أكيد؟ امسح' : 'امسح'}</button></div></div>`).join('')}` : ''}</section>`;
}
function characterPage() {
  const v = S.view, cat = S.cat, U = S.ui, L = cat.lookOptions;
  const own = id => v.owned.includes(id);
  const bal = v.balance;
  const fed = v.pet.fedToday;
  return `<section class="card"><h2>شكل الشخصية ${infoBtn('money')}</h2>
    <div class="preview">${avatar(v.equip, v.look, 120)}<div class="money" role="status"><span>معايا</span><b class="js-balance">${ar(bal)}</b><span>دولار</span></div></div>
    ${infoNote('money', moneyLines(v))}
    ${energyBar(v)}
    <div class="actions"><a class="btn primary" href="/wardrobe" data-link>افتح الدولاب</a></div>
    ${choices('لون البشرة', 'skin', L.skin, v.look.skin)}${choices('شكل الشعر', 'hairStyle', L.hairStyle, v.look.hairStyle)}${choices('لون الشعر', 'hairColor', L.hairColor, v.look.hairColor)}${choices('دقن', 'beard', L.beard, v.look.beard)}
    ${choices('نضارة', 'glasses', [{ value: 'no', label: 'من غير' }, { value: 'yes', label: 'بنضارة' }], v.look.glasses ? 'yes' : 'no')}${choices('البنية', 'build', L.build, v.look.build)}
    ${infoBtn('glasses')}${infoNote('glasses', 'النضارة اللي بتشتريها من المحل بتظهر لو لبستها.')}</section>
  <section class="card"><h2>الأكل ${infoBtn('food')}</h2>${petBlock(v)}
    ${infoNote('food', `كل يوم لازم الشخصية تاكل بـ${ar(cat.FOOD_TARGET)} دولار على الأقل. لو يومين عدوا من غير أكل، بتموت ويتمسح اللي اشتريته وفلوسك.`)}
    <div class="grid tight">${cat.foods.map(f => { const nm = f.name.split(' ').slice(1).join(' ') || f.name; const can = !fed && bal >= f.price; return `<div class="item sm"><div class="emo"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">${FOOD_ICON[f.id] || ''}</svg></div><strong>${esc(nm)}</strong>${priceTag(f.price, can)}<button class="small ${can ? 'primary' : ''}" data-action="feed" data-id="${f.id}" ${can ? '' : 'disabled'}>${fed ? 'شبعت' : can ? 'أكّل' : 'ناقص'}</button></div>`; }).join('')}</div></section>
  <section class="card"><h2>الأوضة والأثاث</h2>${room(v.owned, v.equip, v.look)}
    <div class="grid tight">${cat.furniture.map(it => { const has = own(it.id), can = bal >= it.price; return `<div class="item sm"><strong>${esc(it.name)}</strong>${has ? `<span class="tag ok">${SVG_CHECK} معاك</span>` : priceTag(it.price, can)}${has ? '' : `<button class="small ${can ? 'primary' : ''}" data-action="buy" data-id="${it.id}" ${can ? '' : 'disabled'}>${can ? 'اشتري' : 'ناقص'}</button>`}</div>`; }).join('')}</div></section>
  <section class="card"><h2>محل اللبس ${infoBtn('shop')}</h2>${infoNote('shop', 'اشتري بالدولارات، وبعدين «البس» أو «اقلع».')}
    <div class="choices">${cat.slots.map(x => `<button data-action="slot" data-v="${x.value}" aria-pressed="${U.slot === x.value}">${x.label}</button>`).join('')}</div>
    <div class="grid">${cat.clothes.filter(c => c.slot === U.slot).map(c => {
      const has = own(c.id), worn = v.equip[c.slot] === c.id && has;
      return `<div class="item">${clothPreview(c, v.look)}<strong>${esc(c.name)}</strong><span class="note">${ar(c.price)} دولار${has ? ' · اشتريته' : ''}</span>${!has ? `<button class="small" data-action="buy" data-id="${c.id}" ${bal < c.price ? 'disabled' : ''}>${bal >= c.price ? 'اشتري' : `ناقصك ${ar(c.price - bal)}`}</button>` : `<button class="small ${worn ? '' : 'primary'}" data-action="equip" data-id="${c.id}">${worn ? 'اقلع' : 'البس'}</button>`}</div>`;
    }).join('')}</div></section>`;
}
function energyBar(v, label) {
  const e = Math.max(0, Math.min(100, Number(v.energy) || 0));
  const name = label || 'طاقة الشخصية';
  return `<div class="bar energy big" role="progressbar" aria-label="${name}" aria-valuenow="${e}" aria-valuemin="0" aria-valuemax="100"><div style="width:${e}%"></div></div><div class="mini"><span>${name} ${ar(e)}/١٠٠</span></div>`;
}
function wardrobePage() {
  const v = S.view;
  if (!v) return `<section class="card"><h2>الدولاب</h2><p>سجّل دخول عشان تشوف دولابك.</p><a class="btn primary" href="/" data-link>دخول</a></section>`;
  const cat = S.cat, own = id => v.owned.includes(id), bal = v.balance;
  const worn = c => v.equip[c.slot] === c.id && own(c.id);
  const groups = cat.slots.map(sl => {
    const list = cat.clothes.filter(c => c.slot === sl.value);
    if (!list.length) return '';
    const cards = list.map(c => {
      const has = own(c.id), can = bal >= c.price;
      return `<div class="item sm${has ? '' : ' locked'}">${clothPreview(c, v.look)}<strong>${esc(c.name)}</strong>${has ? `<button class="small ${worn(c) ? '' : 'primary'}" data-action="equip" data-id="${c.id}">${worn(c) ? 'اقلع' : 'البس'}</button>` : `${priceTag(c.price, can)}<button class="small ${can ? 'primary' : ''}" data-action="buy" data-id="${c.id}" ${can ? '' : 'disabled'}>${can ? 'اشتري' : 'ناقص'}</button>`}</div>`;
    }).join('');
    return `<section class="card"><h2>${esc(sl.label)}</h2><div class="grid tight">${cards}</div></section>`;
  }).join('');
  return `<section class="card"><h2>دولابي</h2>
    <div class="preview">${avatar(v.equip, v.look, 130)}<div class="money" role="status"><span>معايا</span><b class="js-balance">${ar(bal)}</b><span>دولار</span></div></div>
    ${energyBar(v)}
    <div class="actions"><a class="btn primary" href="/character" data-link>المحل والأوضة</a></div>${infoNote('money', moneyLines(v))}</section>${groups}`;
}

// ---------- quiz ----------
function quizHomePage() {
  const v = S.view, U = S.ui, Q = U.quiz;
  if (!v) return `<section class="card"><h2>الكويز</h2><p>سجّل دخول عشان تعمل كويز.</p><a class="btn primary" href="/" data-link>دخول</a></section>`;
  const list = Q && Q.list;
  const rows = !list ? '<p class="note">جاري التحميل…</p>' : (list.length ? list.map(q => `<div class="row"><div class="main"><b>${esc(q.title)}</b><span class="note">${ar(q.count)} سؤال${q.best === null ? '' : ` · أحسن نتيجة ${ar(q.best)}/${ar(q.count)}`}</span></div><div class="actions" style="margin:0"><a class="btn small primary" href="/quiz/${q.id}" data-link>ابدأ</a><button class="small ghost" data-action="qdel" data-id="${q.id}">امسح</button></div></div>`).join('') : '<p class="note">لسه مفيش كويزات.</p>');
  return `<section class="card"><h2>كويز جديد ${infoBtn('quiz')}</h2>
    ${infoNote('quiz', 'الصق نص صفحة من مذكراتك، والتطبيق يعمل منه أسئلة اختيار من متعدد من نفس كلامك، والإجابة بتتصح صح وغلط.')}
    <label class="f" for="qt">اسم الكويز (اختياري)</label><input id="qt" type="text" maxlength="80" data-model="qtitle" value="${esc(U.qtitle || '')}">
    <label class="f" for="qx">نص الصفحة</label><textarea id="qx" rows="6" data-model="qtext" placeholder="الصق نص الصفحة هنا…">${esc(U.qtext || '')}</textarea>
    <div class="choices">${[5, 8, 12].map(n => `<button data-action="qcount" data-v="${n}" aria-pressed="${(U.qcount || 8) === n}">${ar(n)} أسئلة</button>`).join('')}</div>
    <div class="actions"><button class="primary" data-action="qcreate" ${Q && Q.busy ? 'disabled' : ''}>${Q && Q.busy ? 'جاري التوليد…' : 'اعمل الكويز'}</button><label class="btn${Q && Q.busy ? ' busy' : ''}" for="qphoto" aria-label="كويز من صورة">${camIcon} صورة مذكرة</label><input id="qphoto" class="vh" type="file" accept="image/*" data-qphoto="1"></div>
  </section>
  <section class="card"><h2>كويزاتي</h2>${rows}</section>`;
}
function quizPlayPage() {
  const Q = S.ui.quiz;
  if (!S.view) return `<section class="card"><h2>الكويز</h2><p>سجّل دخول الأول.</p><a class="btn primary" href="/" data-link>دخول</a></section>`;
  if (!Q || !Q.cur) return '<section class="card"><p class="loading">جاري التحميل…</p></section>';
  const z = Q.cur;
  if (Q.res) {
    const r = Q.res;
    const pct = Math.round(r.score / Math.max(1, r.total) * 100);
    return `<section class="card"><h2>${esc(z.title)}</h2>
      <div class="qscore"><b>${ar(r.score)}</b><span>من ${ar(r.total)}</span><i>${ar(pct)}٪</i></div>
      <div class="bar big"><div style="width:${pct}%"></div></div>
      <div class="actions"><button class="primary" data-action="qagain">أعد الكويز</button><a class="btn" href="/quiz" data-link>كويز تاني</a></div>
      <h2>المراجعة</h2>
      ${r.graded.map(g => `<div class="qrev${g.ok ? ' ok' : ''}"><b>${g.ok ? SVG_CHECK : '✕'}</b><div class="main"><span class="note">سؤال ${ar(g.n)}</span>${g.ok ? '' : `<span class="fix">الصح: ${esc(g.correct)}</span>`}</div></div>`).join('')}
    </section>`;
  }
  const i = Q.idx, q = z.questions[i];
  if (!q) return '<section class="card"><p class="loading">جاري التحميل…</p></section>';
  return `<section class="card"><h2>${esc(z.title)}</h2>
    <div class="qprog"><span>${ar(i + 1)} / ${ar(z.questions.length)}</span><div class="bar"><div style="width:${Math.round(i / z.questions.length * 100)}%"></div></div></div>
    <p class="qtext">${esc(q.q)}</p>
    <div class="qopts">${q.options.map((o, k) => `<button data-action="qpick" data-v="${k}">${esc(o)}</button>`).join('')}</div>
  </section>`;
}
function logPage() { return `<section class="card"><h2>السجل</h2>${logHtml(S.view)}</section>`; }
const peopleListHtml = P => !P ? '<p class="note">جاري التحميل…</p>' : P.short ? '<p class="note">اكتب حرفين على الأقل من الاسم أو اسم المستخدم.</p>' : (P.results.length ? P.results.map(p => `<div class="prow"><a class="person" href="/u/${encodeURIComponent(p.username)}" data-link>${pic(p, 44)}<div class="main"><b>${esc(p.displayName)}</b>${p.running ? `<span class="note live-line">${dotLive}بيذاكر دلوقتي${p.subject ? ': ' + esc(p.subject) : ''} · ${liveEl(p.since)}</span>` : ''}<span class="note">@${esc(p.username)}</span></div></a>${p.friend && p.friend !== 'self' ? `<div class="pact">${friendBtns(p.username, p.friend)}</div>` : ''}</div>`).join('') : '<p class="note">مفيش حد بالاسم ده.</p>');
function peoplePage() {
  const U = S.ui, P = U.people;
  if (!S.view) return `<section class="card"><h2>دوّر على حد</h2><p>سجّل دخول عشان تدوّر على ناس وتضيفهم.</p><a class="btn primary" href="/" data-link>دخول</a></section>`;
  return `<section class="card"><h2>دوّر على حد</h2><div class="callout public">مفيش قايمة بكل الناس. اكتب اسم الشخص أو اسم المستخدم بتاعه عشان تلاقيه. ولو معاك لينك ملفه تقدر تفتحه علطول.</div>
    <form data-form="search"><label class="f" for="q">الاسم أو اسم المستخدم</label><input id="q" type="search" data-model="q" value="${esc(U.q)}" placeholder="اكتب حرفين على الأقل" autocomplete="off"></form>
    <div id="plist">${peopleListHtml(P)}</div></section>`;
}
function profilePage() {
  const v = S.ui.profile;
  if (!v) return '<p class="loading">جاري التحميل…</p>';
  if (v.error) return `<section class="card"><h2>مش موجود</h2><p>${esc(v.error)}</p><a class="btn" href="/people" data-link>رجوع للناس</a></section>`;
  const run = v.running;
  return `<section class="card">${v.user.photoV ? `<div class="bigpic"><img class="pimg" src="/api/photo/${encodeURIComponent(v.user.username)}?v=${v.user.photoV}" alt="" width="110" height="110"></div>` : ''}<h2>${esc(v.user.displayName)}</h2><p class="note">@${esc(v.user.username)}${v.isMe ? ' (ده ملفك)' : ''}</p>
    <div class="callout public"><b>ملف عام</b>أي حد معاه اللينك يقدر يشوف الصفحة دي. اللي ظاهر هنا: الساعات والمواضيع والأيام والسجل والشخصية واللبس والأثاث والفلوس.</div>
    ${v.friend && v.friend !== 'self' ? `<div class="actions friendbar">${friendBtns(v.user.username, v.friend, true)}</div>` : ''}
    ${run ? `<p class="note live-line">${dotLive}بيذاكر دلوقتي: <strong>${esc(subjName(run.subject))}</strong> · ${liveEl(run.since)}</p>` : ''}
    <div class="stats"><div class="stat"><b>${hoursText(v.allMs)}</b>إجمالي المذاكرة</div><div class="stat"><b>${ar(v.studiedDays)}</b>يوم ذاكره</div><div class="stat"><b>${hoursText(v.week.ms)}</b>الأسبوع ده</div><div class="stat"><b>${hoursText(v.todayMs)}</b>النهارده</div></div>
    ${streakBar(v, 'profile')}
    ${v.isMe ? '<div class="actions"><a class="btn primary" href="/wardrobe" data-link>دولاب الشخصية</a></div>' : ''}</section>
  <section class="card"><h2>المواضيع</h2>${v.subjectsTotal.length ? v.subjectsTotal.map(s => row(subjName(s.name), '', hoursText(s.ms))).join('') : '<p class="note">لسه مفيش مواضيع.</p>'}</section>
  <section class="card"><h2>الشخصية</h2><div class="preview">${avatar(v.equip, v.look, 120)}<div class="money"><span>معاه</span><b>${ar(v.balance)}</b><span>دولار</span></div></div>
    <p class="note">${moneyLines(v)}</p>${energyBar(v)}${petBlock(v)}
    ${room(v.owned, v.equip, v.look)}
    <p class="note">الأثاث اللي اشتراه: ${v.owned.filter(id => S.cat.furniture.some(f => f.id === id)).map(id => esc(S.cat.furniture.find(f => f.id === id).name)).join('، ') || 'لسه مفيش'}</p>
    <p class="note">اللبس اللي اشتراه: ${v.owned.filter(id => clothById(id)).map(id => esc(clothById(id).name) + (v.equip[clothById(id).slot] === id ? ' (لابسه)' : '')).join('، ') || 'لسه مفيش'}</p></section>
  <section class="card"><h2>السجل</h2>${logHtml(v)}</section>`;
}
function pushCard() {
  const P = S.ui.push;
  if (!P) return '<p class="loading">جاري التحميل…</p>';
  if (P.error) return `<p class="note">${esc(P.error)}</p>`;
  if (!pushSupported()) return `<p class="note">${isIOS() ? 'الإشعارات على الآيفون بتشتغل لما تضيف التطبيق على الشاشة الرئيسية (iOS 16.4 وأحدث) وتفتحه من الأيقونة.' : 'المتصفح ده مش بيدعم الإشعارات.'}</p>`;
  if (isIOS() && !standalone()) return '<p class="note">انت فاتح التطبيق من المتصفح. ضيفه على الشاشة الرئيسية وافتحه من الأيقونة عشان الإشعارات تشتغل على الآيفون.</p>';
  if (!P.ready) return '<p class="note">الإشعارات مش متظبطة على السيرفر دلوقتي. جرّب تاني بعدين.</p>';
  return `<p class="note">هنبعتلك إشعار لما يجيلك رسالة خاصة، أو طلب صداقة، أو رسالة في جروب. وكمان لو وقفت العداد، هنفكّرك كل نص ساعة لحد ما تبدأ جلسة تانية. وكمان بالليل، لو لسه محققتش هدف اليوم وسلسلتك على وشك تنكسر، هنبعتلك تنبيه واحد بس في اليوم.</p>
    <div class="actions"><button class="${P.on ? 'danger' : 'primary'}" data-action="pushtoggle" data-on="${P.on ? '0' : '1'}">${P.on ? 'اقفل الإشعارات' : 'فعّل الإشعارات'}</button></div>
    ${P.on ? `<p class="note">شغالة على ${ar(P.devices || 0)} جهاز.</p>` : ''}`;
}
function accountPage() {
  const v = S.view, U = S.ui;
  const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const link = `${location.origin}/u/${encodeURIComponent(v.user.username)}`;
  return `<section class="card"><h2>حسابي</h2><p class="note">اسم المستخدم: <b dir="ltr">${esc(v.user.username)}</b></p>
    <div class="callout public"><b>ملفك عام</b>أي حد يفتح اللينك ده يشوف مذاكرتك: <a href="/u/${encodeURIComponent(v.user.username)}" data-link dir="ltr">${esc(link)}</a><div class="actions"><button class="small" data-action="copylink" data-v="${esc(link)}">انسخ اللينك</button></div></div>
    <div class="photobox">${v.user.photoV ? `<img class="pimg" src="/api/photo/${encodeURIComponent(v.user.username)}?v=${v.user.photoV}" alt="صورتك" width="96" height="96">` : '<div class="pimg ph" aria-hidden="true">📷</div>'}<div><b>صورة البروفايل</b><p class="note">بتظهر لكل الناس: في ملفك، وقايمة الناس، والجروبات والشات.</p><div class="actions"><label class="btn small" for="photo-file">${v.user.photoV ? 'غيّر الصورة' : 'اختار صورة'}</label><input id="photo-file" class="vh" type="file" accept="image/*" data-photo="1">${v.user.photoV ? '<button class="small ghost" data-action="rmphoto">شيل الصورة</button>' : ''}</div></div></div>
    <form data-form="name"><label class="f" for="dn">الاسم اللي بيظهر للناس</label><input id="dn" type="text" name="displayName" maxlength="30" value="${esc(v.user.displayName)}"><div class="actions"><button class="primary" type="submit">احفظ الاسم</button></div></form></section>
  <section class="card"><h2>الإشعارات</h2>${pushCard()}</section>
  <section class="card"><h2>المظهر</h2><div class="choices seg"><button data-action="theme" data-v="dark" aria-pressed="${cur === 'dark'}">داكن</button><button data-action="theme" data-v="light" aria-pressed="${cur === 'light'}">فاتح</button></div><p class="note">الاختيار بيتحفظ على الجهاز ده بس. الوضع الداكن هو الأصلي.</p></section>
  <section class="card"><h2>نسخة احتياطية</h2><p class="note">بياناتك متخزنة على السيرفر وبتظهر على أي جهاز تدخل منه. دي نسخة إضافية على ملف، وبنفس شكل نسخة الصفحة القديمة، فتقدر ترجّع بيها بيانات الصفحة القديمة.</p>
    <div class="actions"><a class="btn" href="/api/export" download="study-backup.json">نزّل نسخة احتياطية</a></div>
    <p class="note">للاسترجاع: الصق النص هنا. الاسترجاع بيحط النسخة مكان بياناتك الحالية، وبياناتك الحالية بتتحفظ في السيرفر قبلها ومبتتمسحش.</p>
    <textarea class="mono" rows="4" data-model="rs" placeholder="الصق النسخة الاحتياطية هنا" aria-label="الصق النسخة الاحتياطية">${esc(U.rs)}</textarea>
    <div class="actions"><button class="${U.rsSure ? 'danger' : ''}" data-action="restore">${U.rsSure ? 'أكيد؟ ارجّع من النسخة' : 'رجّع من النسخة'}</button></div>
    ${U.bkMsg ? `<p class="note" role="status">${esc(U.bkMsg)}</p>` : ''}</section>
  <section class="card"><h2>تغيير الباسورد</h2><form data-form="pw"><label class="f" for="op">الباسورد الحالي</label><input id="op" class="ltr" type="password" name="oldPassword" autocomplete="current-password"><label class="f" for="np">الباسورد الجديد (٨ حروف على الأقل)</label><input id="np" class="ltr" type="password" name="newPassword" autocomplete="new-password"><div class="actions"><button type="submit">غيّر الباسورد</button></div></form></section>
  <section class="card"><h2>كود الاسترجاع</h2><p class="note">لو نسيت الباسورد بتدخل بالكود ده. عمل كود جديد بيبطّل القديم.</p>${U.rcNew ? `<div class="money" style="margin:10px 0"><b dir="ltr" style="font-size:24px">${esc(U.rcNew)}</b></div><p class="note">احفظه دلوقتي، مش هيظهر تاني.</p>` : `<form data-form="rcnew"><label class="f" for="rcp">الباسورد</label><input id="rcp" class="ltr" type="password" name="password" autocomplete="current-password"><div class="actions"><button type="submit">اعمل كود جديد</button></div></form>`}</section>
  <section class="card"><div class="actions"><button data-action="logout">اخرج</button></div></section>`;
}


// ----- groups -----
const liveEl = since => `<b class="live" dir="ltr" data-since="${since}">${clock(Math.max(0, Date.now() + (S.skew || 0) - since))}</b>`;
const statusHtml = m => m.studying ? `${dotLive}بيذاكر دلوقتي${m.subject ? ': ' + esc(m.subject) : ''} · ${liveEl(m.since)}` : 'مش بيذاكر دلوقتي';
const memHM = ms => { const m = Math.floor(ms / 60000); return `${ar(Math.floor(m / 60))}:${ar(String(m % 60).padStart(2, '0'))}`; };
function membersHtml(ms) {
  return ms.slice().sort((a, b) => (b.studying - a.studying) || (b.todayMs - a.todayMs)).map(m => `<a class="mrow${m.studying ? ' on' : ''}" href="/u/${encodeURIComponent(m.username)}" data-link>${pic(m, 40)}<div class="mmain"><b>${esc(m.displayName)}</b><span class="mst">${m.studying ? `<i class="dot"></i>بيذاكر${m.subject ? ' ' + esc(m.subject) : ''} · ${liveEl(m.since)}` : 'مش بيذاكر دلوقتي'}</span></div><div class="mstats"><span><em>النهارده</em><b>${memHM(m.todayMs)}</b></span><span><em>الأسبوع</em><b>${memHM(m.weekMs)}</b></span></div></a>`).join('');
}
const chatIcon = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 10.5h7M8.5 13.5h4.5"/></svg>';
const tfmt = ms => new Date(ms).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: false, day: 'numeric', month: 'short', timeZone: S.view?.tz });
// A chat photo is loaded one message at a time and only when it comes near the screen,
// so a conversation with many photos still opens fast.
function photoTag(src, w, h) {
  const dims = w && h ? ` width="${w}" height="${h}"` : '';
  return `<img class="pmsgimg" src="${src}" alt="صورة" data-photo="${src}" loading="lazy" decoding="async"${dims}>`;
}
function voiceTag(src, ms) {
  const d = ms ? ` · ${ar(Math.max(1, Math.round(ms / 1000)))} ث` : '';
  return `<audio class="voice" controls preload="none" src="${src}" aria-label="تسجيل صوتي${d}"></audio>`;
}
function chatHtml(G) {
  if (!G.msgs.length) return '<p class="note">لسه مفيش رسايل. ابدأ الكلام.</p>';
  const gid = G.info && G.info.group ? G.info.group.id : G.id;
  return (G.hasMore ? '<div class="actions"><button class="small" data-action="older">رسايل أقدم</button></div>' : '') + G.msgs.map(m => {
    const editing = G.edit === m.id;
    const inner = m.deleted ? 'الرسالة دي اتمسحت'
      : editing ? `<form class="editform" data-form="gedit" data-id="${m.id}"><input type="text" name="body" maxlength="1000" value="${esc(m.body)}" autocomplete="off" aria-label="عدّل الرسالة"><button class="primary small" type="submit">حفظ</button><button class="ghost small" type="button" data-action="canceledit">إلغاء</button></form>`
      : (m.photo ? photoTag(`/api/groups/${gid}/messages/${m.id}/photo`, m.w, m.h) + (m.body ? `<div class="pcap">${esc(m.body)}</div>` : '')
        : m.audio ? voiceTag(`/api/groups/${gid}/messages/${m.id}/audio`, m.ms)
          : esc(m.body));
    return `<div class="msg${m.mine ? ' mine' : ''}${m.photo && !m.deleted ? ' hasphoto' : ''}${m.audio && !m.deleted ? ' hasvoice' : ''}"><div class="meta">${m.photoV ? `<img class="pimg tiny" src="/api/photo/${encodeURIComponent(m.username)}?v=${m.photoV}" alt="" width="22" height="22">` : ''}<a href="/u/${encodeURIComponent(m.username)}" data-link>${esc(m.displayName)}</a> · ${esc(tfmt(m.at))}${m.editedAt && !m.deleted ? ' · اتعدلت' : ''}${m.deleted || editing ? '' : m.mine ? `${!m.photo && !m.audio ? ` <button class="ghost small" data-action="gedit" data-id="${m.id}">عدّل</button>` : ''} <button class="ghost small" data-action="delmsg" data-id="${m.id}">امسح</button>` : G.info.group.isOwner ? ` <button class="ghost small" data-action="delmsg" data-id="${m.id}">امسح</button>` : ''}</div><div class="body${m.deleted ? ' gone' : ''}${m.photo && !m.deleted ? ' photobody' : ''}${m.audio && !m.deleted ? ' voicebody' : ''}">${inner}</div></div>`;
  }).join('');
}
function groupsPage() {
  const U = S.ui, L = U.groups;
  return `<section class="card"><h2>الجروبات</h2><p class="note">اعمل جروب وادّي الكود لصحابك، أو ادخل جروب بالكود. جوه الجروب تشوفوا مين بيذاكر دلوقتي وساعات النهارده وتتكلموا في شات.</p>
    ${L ? (L.length ? L.map(g => `<div class="prow"><a class="person" href="/g/${g.id}" data-link><div class="main"><b>${esc(g.name)}${g.mine ? ' ⭐' : ''}</b><span class="note">${ar(g.members)} عضو · ${ar(g.studyingNow)} بيذاكروا دلوقتي${g.description ? ' · ' + esc(g.description) : ''}</span></div></a><a class="iconbtn" href="/g/${g.id}/chat" data-link aria-label="شات الجروب">${chatIcon}</a></div>`).join('') : '<p class="note">انت مش في أي جروب لسه.</p>') : '<p class="note">جاري التحميل…</p>'}</section>
  <section class="card"><h2>جروب جديد</h2><form data-form="mkgroup"><label class="f" for="gn">اسم الجروب</label><input id="gn" type="text" name="name" maxlength="30" required><label class="f" for="gd">وصف (اختياري)</label><input id="gd" type="text" name="description" maxlength="200"><div class="actions"><button class="primary" type="submit">اعمل الجروب</button></div></form></section>
  <section class="card"><h2>ادخل جروب</h2><form data-form="joingroup"><label class="f" for="gc">كود الجروب</label><input id="gc" class="ltr" type="text" name="code" autocapitalize="characters" maxlength="12" required><div class="actions"><button class="primary" type="submit">ادخل</button></div></form></section>`;
}
function joinPage() {
  const J = S.ui.join;
  if (!J) return '<p class="loading">جاري التحميل…</p>';
  if (J.error) return `<section class="card"><h2>كود غلط</h2><p>${esc(J.error)}</p><a class="btn" href="/groups" data-link>الجروبات</a></section>`;
  return `<section class="card"><h2>${esc(J.name)}</h2>${J.description ? `<p>${esc(J.description)}</p>` : ''}<p class="note">${ar(J.members)} عضو.</p>
    <div class="callout public">لما تدخل الجروب، الأعضاء هيشوفوا لما تكون بتذاكر وساعاتك النهارده، وتقدر تكلمهم في الشات.</div>
    <div class="actions">${J.already ? `<a class="btn primary" href="/g/${J.id}" data-link>انت عضو، افتح الجروب</a>` : '<button class="primary big" data-action="dojoin">ادخل الجروب</button>'}</div></section>`;
}
function groupPage() {
  const G = S.ui.group;
  if (!G || (!G.info && !G.error)) return '<p class="loading">جاري التحميل…</p>';
  if (G.error) return `<section class="card"><h2>الجروب مش موجود</h2><p>${esc(G.error)}</p><a class="btn" href="/groups" data-link>الجروبات</a></section>`;
  const g = G.info.group, link = `${location.origin}/join/${g.code}`, ms = G.info.members;
  const studying = ms.filter(m => m.studying).length;
  return `<section class="card ghead"><div class="gtop"><div class="gname"><h2>${esc(g.name)}</h2><p class="note">${ar(ms.length)} عضو · ${ar(studying)} بيذاكروا دلوقتي</p></div><a class="iconbtn" href="/g/${g.id}/chat" data-link aria-label="شات الجروب" title="شات الجروب">${chatIcon}</a></div>${g.description ? `<p class="gdesc">${esc(g.description)}</p>` : ''}</section>
  <section class="card callcard"><div class="crow"><div><b>مكالمة مذاكرة</b><span class="note">${G.info.callCount ? `${ar(G.info.callCount)} في المكالمة دلوقتي` : 'مفيش حد في المكالمة'}</span></div><button class="primary small" data-action="joincall" data-g="${g.id}">ادخل المكالمة</button></div></section>
  <section class="card"><h2>الأعضاء</h2><div id="members" class="mlist">${membersHtml(ms)}</div></section>
  <section class="card"><details class="gset"><summary>الدعوة والإعدادات</summary>
    <div class="callout public"><b>كود الدخول: <span dir="ltr">${esc(g.code)}</span></b>أي حد معاه الكود أو اللينك يقدر يدخل الجروب. <span dir="ltr">${esc(link)}</span><div class="actions"><button class="small" data-action="copylink" data-v="${esc(link)}">انسخ لينك الدعوة</button>${g.isOwner ? '<button class="small" data-action="newcode">غيّر الكود</button>' : ''}</div></div>
    ${g.isOwner ? `<p class="note">شيل عضو</p>${ms.filter(m => m.userId !== G.info.me).map(m => `<div class="row"><span>${esc(m.displayName)}</span><button class="small ghost" data-action="kick" data-id="${m.userId}">شيله</button></div>`).join('') || '<p class="note">مفيش حد تاني.</p>'}` : ''}
    <div class="actions"><button data-action="leave">اخرج من الجروب</button></div></details></section>`;
}
const camIcon = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5h3l1.5-2.5h7L17 8.5h3v10.5H4z"/><circle cx="12" cy="13.4" r="3.3"/></svg>';
const micIcon = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>';
const stopIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="3"/></svg>';
const micBtn = kind => `<button type="button" class="photobtn micbtn" data-action="rec" data-kind="${kind}" aria-label="سجل صوت" title="سجل صوت">${micIcon}</button>`;
function groupChatPage() {
  const G = S.ui.group;
  if (!G || (!G.info && !G.error)) return '<div class="chatfull"><p class="loading">جاري التحميل…</p></div>';
  if (G.error) return `<div class="chatfull"><div class="chead"><a class="iconbtn" href="/groups" data-link aria-label="رجوع">→</a><div class="gname"><h2>الجروب مش موجود</h2><p class="note">${esc(G.error)}</p></div></div></div>`;
  const g = G.info.group;
  return `<div class="chatfull" data-g="${g.id}"><div class="chead"><a class="iconbtn" href="/g/${g.id}" data-link aria-label="رجوع للجروب">→</a><a class="gname" href="/g/${g.id}" data-link><h2>${esc(g.name)}</h2><p class="note">${ar(G.info.members.length)} عضو · دوس للتفاصيل</p></a></div>
    <div id="chatlist" class="chatlist full" role="log" aria-live="polite">${chatHtml(G)}</div>
    <form data-form="chat" class="chatform full"><input type="text" name="body" maxlength="1000" autocomplete="off" placeholder="اكتب رسالة" aria-label="اكتب رسالة"><label class="photobtn" title="ابعت صورة" aria-label="ابعت صورة">${camIcon}<input type="file" accept="image/*" data-msgphoto="group" hidden></label>${micBtn('group')}<button class="primary" type="submit">ابعت</button></form></div>`;
}
async function loadGroup(id, keepMsgs) {
  const U = S.ui;
  const [info, ms] = await Promise.all([api('GET', `/api/groups/${id}`), keepMsgs ? null : api('GET', `/api/groups/${id}/messages`)]);
  if (!U.group || U.group.id !== id) return;
  U.group.info = info;
  if (ms) { U.group.msgs = ms.messages; U.group.hasMore = ms.hasMore; }
}
let pollBusy = false;
async function pollGroup() {
  const G = S.ui.group;
  if ((S.route?.name !== 'group' && S.route?.name !== 'groupchat') || !G || G.error || !G.info || document.hidden || pollBusy) return;
  pollBusy = true;
  try {
    const last = G.msgs.length ? G.msgs[G.msgs.length - 1].id : 0;
    const [info, nm] = await Promise.all([api('GET', `/api/groups/${G.id}`), api('GET', `/api/groups/${G.id}/messages?after=${last}`)]);
    if (S.ui.group !== G) return;
    G.info = info;
    // refresh the text of messages that may have been deleted lately
    const mem = document.getElementById('members'); if (mem) mem.innerHTML = membersHtml(info.members);
    if (nm.messages.length) { G.msgs.push(...nm.messages); drawChat(true); }
  } catch (e) { if (e.status === 404) { S.ui.group = { id: G.id, error: e.message }; render(); } } finally { pollBusy = false; }
}
function drawChat(stick) {
  const el = document.getElementById('chatlist'); if (!el) return;
  const atBottom = stick ? true : (el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  el.innerHTML = chatHtml(S.ui.group);
  if (atBottom) el.scrollTop = el.scrollHeight;
}
setInterval(pollGroup, 4000);

function dueText(ms) {
  return new Date(ms).toLocaleString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: S.view?.tz });
}
function hhmmNow(ms) {
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: S.view?.tz });
}
function tasksPage() {
  const v = S.view, U = S.ui, list = v.tasks || [];
  const now = nowServer();
  const open = list.filter(t => !t.done), done = list.filter(t => t.done);
  const row = t => {
    const late = !t.done && t.dueAt < now;
    return `<div class="task${t.done ? ' done' : ''}${late ? ' late' : ''}"><button class="tcheck" data-action="taskdone" data-id="${t.id}" data-done="${t.done ? 0 : 1}" aria-pressed="${t.done ? 'true' : 'false'}" aria-label="${t.done ? 'شيل علامة الإنجاز' : 'علّم إنها خلصت'}">${CHECK_SVG}</button><div class="tmain"><b>${esc(t.title)}</b><span class="note">${esc(dueText(t.dueAt))}${late ? ' · فات معاده' : ''}${t.done ? ' · خلصتها' : ''}</span></div><button class="ghost small" data-action="taskdel" data-id="${t.id}">امسح</button></div>`;
  };
  const form = !U.taskForm ? '' : `<section class="card tnew"><form data-form="mktask">
      <label class="f" for="tt">المهمة</label><input id="tt" type="text" name="title" maxlength="120" placeholder="مثلاً: مراجعة فارما فصل ٣" required autocomplete="off">
      <div class="taskwhen"><div><label class="f" for="td">التاريخ</label><input id="td" type="date" name="date" value="${esc(v.today)}" required></div><div><label class="f" for="tm">الوقت</label><input id="tm" type="time" name="time" value="${hhmmNow(now + 3600000)}" required></div></div>
      <div class="actions"><button class="primary" type="submit">ضيف المهمة</button><button class="ghost" type="button" data-action="taskclose">إلغاء</button></div>
      <p class="note">هيوصلك إشعار في وقت المهمة، ولو خلصتها أو مسحتها قبل المعاد الإشعار مبيجيش.</p>
    </form></section>`;
  const head = `<div class="chead tchead"><a class="iconbtn" href="/" data-link aria-label="رجوع للصفحة الرئيسية">→</a><div class="gname"><h2>المهام</h2><p class="note">اكتب مهامك، وحدد لكل واحدة معاد، وهيوصلك إشعار في وقتها.</p></div></div>`;
  return `${head}${form}<section class="card"><div class="thead"><h2>المهام (${ar(open.length)})</h2>${U.taskForm ? '' : '<button class="primary small" data-action="tasknew">+ مهمة</button>'}</div>${open.length ? open.map(row).join('') : '<p class="note">مفيش مهام مفتوحة. دوس «+ مهمة» وضيف واحدة.</p>'}</section>
    ${done.length ? `<section class="card"><h2>خلصتها (${ar(done.length)})</h2>${done.map(row).join('')}</section>` : ''}`;
}

// ---------- rendering and live updates ----------
function pageFor(route) {
  const v = S.view;
  if (route.name === 'profile') return [profilePage(), null];
  if (route.name === 'people') return [peoplePage(), '/people'];
  if (route.name === 'join' && !v) return [null, '/'];
  if (route.name === 'join') return [joinPage(), '/groups'];
  if (route.name === 'groups' && v) return [groupsPage(), '/groups'];
  if (route.name === 'group' && v) return [groupPage(), '/groups'];
  if (route.name === 'groupchat' && v) return [groupChatPage(), '/groups'];
  if (!v) return [null, '/'];
  if (route.name === 'tasks' && v) return [tasksPage(), null];
  if (route.name === 'friends') return [friendsPage(), '/friends'];
  if (route.name === 'dm') return [dmPage(), '/friends'];
  if (route.name === 'admin' && v && v.user.admin) return [adminPage(), '/admin'];
  if (route.name === 'character') return [characterPage(), '/character'];
  if (route.name === 'wardrobe' && v) return [wardrobePage(), '/character'];
  if (route.name === 'quiz') return [quizHomePage(), '/quiz'];
  if (route.name === 'quizplay') return [quizPlayPage(), '/quiz'];
  if (route.name === 'log') return [logPage(), '/log'];
  if (route.name === 'account') return [accountPage(), '/account'];
  return [studyPage(), '/'];
}
function render(force) {
  if (S.ui.recovery) { $app.innerHTML = recoveryScreen(); window.scrollTo(0, 0); return; }
  const route = S.route;
  const [inner, active] = pageFor(route);
  const y = window.scrollY;
  if (inner === null) $app.innerHTML = authPage();
  else if (route.name === 'dm') {
    const cur = $app.querySelector('.chatfull[data-dm]');
    if (!force && cur && cur.dataset.dm === String(route.user) && document.getElementById('dmlist')) {
      const h = $app.querySelector('.chead .gname h2'), pr = S.ui.dm && S.ui.dm.peer;
      if (h && pr) h.textContent = pr.displayName;
    } else $app.innerHTML = inner;
  }
  else if (route.name === 'groupchat') {
    // Keep the conversation on screen across background refreshes, so photos already
    // loaded are not fetched again and the reading position does not jump.
    const cur = $app.querySelector('.chatfull[data-g]');
    if (!force && cur && cur.dataset.g === String(route.id) && document.getElementById('chatlist')) {
      const h = $app.querySelector('.chead .gname h2'), g = S.ui.group && S.ui.group.info && S.ui.group.info.group;
      if (h && g) h.textContent = g.name;
    } else $app.innerHTML = inner;
  }
  else $app.innerHTML = shell(inner, active || (route.name === 'profile' ? '/friends' : '/'));
  window.scrollTo(0, y);
  updateLive();
}
function nowServer() { return S.view.now + (Date.now() - S.t0); }
let refetching = false;
function updateLive() {
  const v = S.view;
  if (!v) return;
  const el = Date.now() - S.t0;
  const run = !!v.running;
  const todayMs = v.todayMs + (run ? el : 0);
  const bal = v.balance + (run ? Math.floor(todayMs / 60000) - Math.floor(v.todayMs / 60000) : 0);
  document.querySelectorAll('.js-balance').forEach(n => { n.textContent = ar(bal); });
  const c = document.getElementById('clock');
  if (c) {
    c.textContent = clock(todayMs);
    const tgt = v.target * 3600000;
    document.getElementById('dbar').style.width = Math.min(100, Math.round(todayMs / tgt * 100)) + '%';
    const rem = Math.max(0, tgt - todayMs);
    document.getElementById('dnote').textContent = rem === 0 ? `خلصت هدفك (${ar(v.target)} ساعة). برافو.` : `هدفك ${ar(v.target)} ساعة، فاضل ${hoursText(rem)}.`;
    const wms = v.week.ms + (run ? el : 0);
    const wp = Math.min(100, Math.round(wms / (v.wtarget * 3600000) * 100));
    document.getElementById('wpct').textContent = ar(wp) + '٪';
    document.getElementById('wtxt').textContent = `${hoursText(wms)} من ${ar(v.wtarget)} ساعة`;
    document.getElementById('wbar').style.width = wp + '%';
  }
  if (nowServer() >= v.nextBoundary && !refetching) { refetching = true; refresh().finally(() => { refetching = false; }); }
}
async function refresh(full) {
  try {
    const r = await api('GET', '/api/me');
    setView(r.view);
    if (full) render(); else updateLive();
  } catch (e) { if (e.status === 401) { S.view = null; render(); } }
}
setInterval(updateLive, 1000);
setInterval(() => { if (S.view?.running && !document.hidden) refresh(false); }, 30000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.view && !document.activeElement?.matches?.('input,textarea')) refresh(true);
});

// ---------- routing ----------
// ----- notifications -----
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.go) go(e.data.go); });
}
function urlKey(base64) {
  const pad = '='.repeat((4 - base64.length % 4) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
async function pushLoad() {
  try { S.ui.push = await api('GET', '/api/push/state'); } catch (e) { S.ui.push = { error: e.message }; }
  if (S.route.name === 'account') render();
}
async function pushToggle(on) {
  if (!pushSupported()) return toast(isIOS() ? 'الإشعارات على الآيفون بتشتغل بس لما تضيف التطبيق على الشاشة الرئيسية وتفتحه من هناك.' : 'المتصفح ده مش بيدعم الإشعارات.', true);
  if (isIOS() && !standalone()) return toast('افتح التطبيق من الأيقونة اللي على الشاشة الرئيسية الأول، وبعدين فعّل الإشعارات.', true);
  try {
    const reg = await navigator.serviceWorker.ready;
    if (on) {
      const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (perm !== 'granted') return toast('لازم توافق على الإشعارات من المتصفح.', true);
      const st = S.ui.push || {};
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlKey(st.key || '') });
      await api('POST', '/api/push/subscribe', { subscription: sub.toJSON() });
      await api('POST', '/api/push/settings', { on: true });
      toast('الإشعارات اتفعلت على الجهاز ده.');
    } else {
      const sub = await reg.pushManager.getSubscription();
      if (sub) { const ep = sub.endpoint; try { await sub.unsubscribe(); } catch {} await api('POST', '/api/push/unsubscribe', { endpoint: ep }); }
      await api('POST', '/api/push/settings', { on: false });
      toast('الإشعارات اتقفلت.');
    }
    await pushLoad();
  } catch (e) { toast(e.message || 'مقدرناش نظبط الإشعارات.', true); }
}

function parseRoute(p) {
  if (p === '/character') return { name: 'character' };
  if (p === '/wardrobe') return { name: 'wardrobe' };
  if (p === '/quiz') return { name: 'quiz' };
  const qzm = p.match(/^\/quiz\/(\d+)$/); if (qzm) return { name: 'quizplay', id: Number(qzm[1]) };
  if (p === '/log') return { name: 'log' };
  if (p === '/people') return { name: 'friends' };
  if (p === '/account') return { name: 'account' };
  if (p === '/tasks') return { name: 'tasks' };
  if (p === '/groups') return { name: 'groups' };
  if (p === '/friends') return { name: 'friends' };
  if (p === '/admin') return { name: 'admin' };
  const dmm = p.match(/^\/m\/([^/]+)$/); if (dmm) return { name: 'dm', user: decodeURIComponent(dmm[1]) };
  let gm = p.match(/^\/g\/(\d+)\/chat$/); if (gm) return { name: 'groupchat', id: Number(gm[1]) };
  gm = p.match(/^\/g\/(\d+)$/); if (gm) return { name: 'group', id: Number(gm[1]) };
  gm = p.match(/^\/join\/([A-Za-z0-9]+)$/); if (gm) return { name: 'join', code: gm[1].toUpperCase() };
  const m = p.match(/^\/u\/([^/]+)$/);
  if (m) return { name: 'profile', user: decodeURIComponent(m[1]) };
  return { name: 'study' };
}
async function go(path, push = true) {
  if (push && location.pathname !== path) history.pushState({}, '', path);
  S.route = parseRoute(location.pathname);
  S.ui.err = '';
  window.scrollTo(0, 0);
  if (S.route.name !== 'friends' && S.route.name !== 'dm') refreshBadge();
  if (S.route.name === 'profile') {
    S.ui.profile = null; render();
    try { S.ui.profile = (await api('GET', `/api/profile/${encodeURIComponent(S.route.user)}`)).view; } catch (e) { S.ui.profile = { error: e.message }; }
    if (S.route.name === 'profile') render();
    return;
  }
  if (S.route.name === 'admin' && S.view) {
    S.ui.admin = null; render();
    try { S.ui.admin = await api('GET', '/api/admin/users' + (S.ui.adminQ ? `?q=${encodeURIComponent(S.ui.adminQ)}` : '')); } catch (e) { S.ui.admin = { error: e.message }; }
    if (S.route.name === 'admin') render();
    return;
  }
  if (S.route.name === 'account' && S.view) {
    S.ui.push = null; render();
    await pushLoad();
    return;
  }
  if (S.route.name === 'friends' && S.view) {
    S.ui.fr = null; render();
    try { S.ui.fr = await api('GET', '/api/friends'); S.unread = S.ui.fr.badge; } catch (e) { toast(e.message, true); }
    await refreshSearch();
    if (S.route.name === 'friends') render();
    return;
  }
  if (S.route.name === 'dm' && S.view) {
    const user = S.route.user;
    S.ui.dm = { user, peer: null, msgs: [], hasMore: false, edit: 0 }; render();
    try { const r = await api('GET', `/api/dm/${encodeURIComponent(user)}`); S.ui.dm = { user, peer: r.peer, msgs: r.messages, hasMore: r.hasMore }; } catch (e) { S.ui.dm = { user, error: e.message }; }
    refreshBadge();
    if (S.route.name === 'dm') { render(); const el = document.getElementById('dmlist'); if (el) el.scrollTop = el.scrollHeight; }
    return;
  }
  if (S.route.name === 'groups' && S.view) {
    S.ui.groups = null; render();
    try { S.ui.groups = (await api('GET', '/api/groups')).groups; } catch (e) { toast(e.message, true); }
    if (S.route.name === 'groups') render();
    return;
  }
  if (S.route.name === 'quiz' && S.view) {
    S.ui.quiz = { ...(S.ui.quiz || {}), list: null }; render();
    try { const r = await api('GET', '/api/quiz'); S.ui.quiz = { ...(S.ui.quiz || {}), list: r.quizzes }; } catch (e) { toast(e.message, true); }
    if (S.route.name === 'quiz') render();
    return;
  }
  if (S.route.name === 'quizplay' && S.view) {
    S.ui.quiz = { ...(S.ui.quiz || {}), cur: null, idx: 0, answers: [], res: null };
    render();
    try { const r = await api('GET', `/api/quiz/${S.route.id}`); S.ui.quiz = { ...(S.ui.quiz || {}), cur: r.quiz }; } catch (e) { toast(e.message, true); go('/quiz'); return; }
    if (S.route.name === 'quizplay') render();
    return;
  }
  if (S.route.name === 'join' && S.view) {
    S.ui.join = null; render();
    try { S.ui.join = await api('GET', `/api/groups/preview/${encodeURIComponent(S.route.code)}`); } catch (e) { S.ui.join = { error: e.message }; }
    if (S.route.name === 'join') render();
    return;
  }
  if ((S.route.name === 'group' || S.route.name === 'groupchat') && S.view) {
    const id = S.route.id;
    S.ui.group = { id, info: null, msgs: [], hasMore: false }; render();
    try { await loadGroup(id); } catch (e) { S.ui.group = { id, error: e.message }; }
    if (S.route.name === 'group' || S.route.name === 'groupchat') { render(); const el = document.getElementById('chatlist'); if (el) el.scrollTop = el.scrollHeight; }
    return;
  }
  if (S.view) refresh(false).finally(render); else render();
}
window.addEventListener('popstate', () => go(location.pathname, false));

// ---------- events ----------
const num = v => Math.max(0, Math.floor(Number(String(v).replace(/[٠-٩]/g, c => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[^0-9]/g, '')) || 0));
document.addEventListener('input', e => {
  const m = e.target.dataset?.model;
  if (m) S.ui[m] = e.target.value;
  if (m === 'rs') S.ui.rsSure = false;
});
let searchT;
document.addEventListener('input', e => {
  if (e.target.dataset?.model === 'q') {
    clearTimeout(searchT);
    searchT = setTimeout(async () => {
      await refreshSearch();
      const box = document.getElementById('plist'); if (box && S.route.name === 'friends') box.innerHTML = peopleListHtml(S.ui.people);
    }, 300);
  }
});
document.addEventListener('submit', async e => {
  const f = e.target.dataset?.form;
  if (!f) return;
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target));
  if (f === 'auth') {
    const reg = S.ui.authMode === 'register';
    try {
      const ar_ = await api('POST', reg ? '/api/register' : '/api/login', { ...fd, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
      S.ui.err = '';
      if (ar_.recoveryCode) S.ui.recovery = ar_.recoveryCode;
      const r = await api('GET', '/api/me'); setView(r.view);
      if (S.ui.recovery) return render();
      go(S.route.name === 'join' ? location.pathname : '/');
    } catch (err) { S.ui.err = err.message; render(); }
  } else if (f === 'mktask') {
    const title = String(fd.title || '').trim();
    const when = new Date(`${fd.date}T${fd.time}:00`);
    if (!title) return toast('اكتب اسم المهمة.', true);
    if (isNaN(when.getTime())) return toast('اختار التاريخ والوقت.', true);
    const r = await act('/api/tasks', { title, dueAt: when.getTime() });
    if (r) { S.ui.taskForm = false; render(); }
  } else if (f === 'name') { act('/api/account', { displayName: fd.displayName }); }
  else if (f === 'pw') {
    try { await api('POST', '/api/account/password', fd); toast('اتغير الباسورد.'); e.target.reset(); } catch (err) { toast(err.message, true); }
  } else if (f === 'search') { /* handled by input */ }
  else if (f === 'recover') {
    try { const r = await api('POST', '/api/recover', fd); S.ui.recovery = r.recoveryCode; S.ui.forgot = false; setView((await api('GET', '/api/me')).view); render(); } catch (err) { S.ui.err = err.message; render(); }
  }
  else if (f === 'rcnew') {
    try { const r = await api('POST', '/api/account/recovery-code', fd); S.ui.rcNew = r.recoveryCode; e.target.reset(); render(); } catch (err) { toast(err.message, true); }
  }
  else if (f === 'mkgroup') { try { const r = await api('POST', '/api/groups', fd); go(`/g/${r.id}`); } catch (err) { toast(err.message, true); } }
  else if (f === 'joingroup') { try { const r = await api('POST', '/api/groups/join', fd); go(`/g/${r.id}`); } catch (err) { toast(err.message, true); } }
  else if (f === 'admsearch') {
    e.preventDefault(); S.ui.adminQ = e.target.elements.q.value.trim(); S.ui.admin = null; render();
    try { S.ui.admin = await api('GET', '/api/admin/users' + (S.ui.adminQ ? `?q=${encodeURIComponent(S.ui.adminQ)}` : '')); } catch (err) { S.ui.admin = { error: err.message }; }
    if (S.route.name === 'admin') render();
  }
  else if (f === 'gedit') {
    const G = S.ui.group; const id = Number(e.target.dataset.id); const body = e.target.elements.body.value;
    if (!G || !body.trim()) return;
    try { const r = await api('POST', `/api/groups/${G.id}/messages/${id}/edit`, { body }); const i = G.msgs.findIndex(x => x.id === id); if (i >= 0) G.msgs[i] = r.message; G.edit = 0; drawChat(false); } catch (err) { toast(err.message, true); }
  }
  else if (f === 'dedit') {
    const D = S.ui.dm; const id = Number(e.target.dataset.id); const body = e.target.elements.body.value;
    if (!D || !body.trim()) return;
    try { const r = await api('POST', `/api/dm/${encodeURIComponent(D.user)}/messages/${id}/edit`, { body }); const i = D.msgs.findIndex(x => x.id === id); if (i >= 0) D.msgs[i] = Object.assign({}, D.msgs[i], { body: r.message.body, editedAt: r.message.editedAt }); D.edit = 0; render(true); } catch (err) { toast(err.message, true); }
  }
  else if (f === 'dmsend') {
    const D = S.ui.dm; const input = e.target.elements.body; const body = input.value;
    if (!body.trim() || !D || !D.peer) return;
    input.disabled = true;
    try { const r = await api('POST', `/api/dm/${encodeURIComponent(D.user)}`, { body }); D.msgs.push(r.message); input.value = ''; const el = document.getElementById('dmlist'); if (el) { el.innerHTML = dmHtml(D); el.scrollTop = el.scrollHeight; } } catch (err) { toast(err.message, true); }
    input.disabled = false; input.focus();
  }
  else if (f === 'chat') {
    const G = S.ui.group; const input = e.target.elements.body; const body = input.value;
    if (!body.trim() || !G) return;
    input.disabled = true;
    try { const r = await api('POST', `/api/groups/${G.id}/messages`, { body }); G.msgs.push(r.message); input.value = ''; drawChat(true); } catch (err) { toast(err.message, true); }
    input.disabled = false; input.focus();
  }
});
document.addEventListener('click', async e => {
  const pic = e.target.closest('[data-photo]');
  if (pic) { e.preventDefault(); return photoView(pic.dataset.photo); }
  if (e.target.closest('#pv')) { document.getElementById('pv')?.remove(); return; }
  const link = e.target.closest('a[data-link]');
  if (link && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(link.getAttribute('href')); return; }
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const a = b.dataset.action, d = b.dataset, U = S.ui, v = S.view;
  switch (a) {
    case 'gedit': if (U.group) { U.group.edit = Number(d.id); drawChat(false); const i = document.querySelector('.editform input'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } return;
    case 'dedit': if (U.dm) { U.dm.edit = Number(d.id); render(true); const i = document.querySelector('.editform input'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } return;
    case 'canceledit': if (U.group) U.group.edit = 0; if (U.dm) U.dm.edit = 0; if (U.group && S.route.name === 'groupchat') drawChat(false); else render(true); return;
    case 'dmmsgdel': {
      if (!U.dm || !U.dm.peer) return;
      try { await api('POST', `/api/dm/${encodeURIComponent(U.dm.user)}/messages/${Number(d.id)}/delete`, {}); const m = U.dm.msgs.find(x => x.id === Number(d.id)); if (m) { m.deleted = true; m.body = ''; m.photo = false; m.audio = false; } const el = document.getElementById('dmlist'); if (el) el.innerHTML = dmHtml(U.dm); toast('اتمسحت.'); } catch (err) { toast(err.message, true); }
      return;
    }
    case 'pushtoggle': await pushToggle(d.on === '1'); return;
    case 'adm-block': { const r = prompt('سبب الحظر (اختياري):'); try { const out = await api('POST', '/api/admin/block', { username: d.u, reason: r || '' }); toast(out.message || 'اتحظر.'); await adminReload(); } catch (err) { toast(err.message, true); } return; }
    case 'adm-unblock': try { const out = await api('POST', '/api/admin/unblock', { username: d.u }); toast(out.message || 'اتفك الحظر.'); await adminReload(); } catch (err) { toast(err.message, true); } return;
    case 'adm-out': if (!confirm(`نطلّع ${d.u} من كل الأجهزة؟`)) return; try { const out = await api('POST', '/api/admin/logout', { username: d.u }); toast(out.message || 'خرج.'); } catch (err) { toast(err.message, true); } return;
    case 'adm-grant': try { const out = await api('POST', '/api/admin/role', { username: d.u, admin: true }); toast(out.message || 'بقى أدمن.'); await adminReload(); } catch (err) { toast(err.message, true); } return;
    case 'adm-revoke': if (!confirm(`تشيل صلاحية الأدمن من ${d.u}؟`)) return; try { const out = await api('POST', '/api/admin/role', { username: d.u, admin: false }); toast(out.message || 'اتشالت.'); await adminReload(); } catch (err) { toast(err.message, true); } return;
    case 'rec': startRec(d.kind); return;
    case 'reccancel': stopRec(false); return;
    case 'authmode': U.authMode = d.v; U.err = ''; return render();
    case 'logview': U.logView = d.v; return render();
    case 'slot': U.slot = d.v; return render();
    case 'info': U.info = U.info === d.k ? '' : d.k; return render();
    case 'qcount': U.qcount = Number(d.v) || 8; return render();
    case 'qcreate': {
      const text = String(U.qtext || '').trim();
      if (text.replace(/\s/g, '').length < 60) return toast('الصق نص صفحة الأول (سطرين على الأقل).', true);
      U.quiz = { ...(U.quiz || {}), busy: true }; render();
      try {
        const r = await api('POST', '/api/quiz', { text, title: U.qtitle || '', count: U.qcount || 8 });
        U.quiz = { ...(U.quiz || {}), busy: false, list: null }; U.qtext = ''; U.qtitle = '';
        toast(`الكويز جاهز: ${r.count} سؤال`);
        return go(`/quiz/${r.id}`);
      } catch (e) { U.quiz = { ...(U.quiz || {}), busy: false }; render(); return toast(e.message, true); }
    }
    case 'qpick': {
      const Q = U.quiz, z = Q && Q.cur;
      if (!z) return;
      Q.answers[Q.idx] = Number(d.v);
      if (Q.idx + 1 < z.questions.length) { Q.idx += 1; return render(); }
      try {
        const r = await api('POST', `/api/quiz/${z.id}/submit`, { answers: Q.answers });
        Q.res = r; Q.list = null; return render();
      } catch (e) { return toast(e.message, true); }
    }
    case 'qagain': {
      const Q = U.quiz; if (!Q) return;
      Q.idx = 0; Q.answers = []; Q.res = null; return render();
    }
    case 'qdel': {
      try { await api('POST', `/api/quiz/${Number(d.id)}/delete`); toast('اتمسح.'); } catch (e) { toast(e.message, true); }
      if (U.quiz) U.quiz.list = null;
      return go('/quiz');
    }
    case 'ask': U.ask = true; return render();
    case 'cancelask': U.ask = false; U.draft = ''; return render();
    case 'joincall': {
      b.disabled = true;
      try { const m = await import('/call.js'); await m.startCall(Number(d.g), S.view && S.view.user ? (S.view.user.displayName || S.view.user.username) : '', msg => { toast(msg, true); go(location.pathname, false); }); }
      catch (err) { toast('مقدرناش نفتح المكالمة. جرب تاني.', true); }
      b.disabled = false; return;
    }
    case 'fr-add': return void friendAct('/api/friends/request', { username: d.u });
    case 'fr-yes': return void friendAct('/api/friends/respond', { username: d.u, accept: true });
    case 'fr-no': return void friendAct('/api/friends/respond', { username: d.u, accept: false });
    case 'fr-remove': return void friendAct('/api/friends/remove', { username: d.u }, !!d.sure);
    case 'dmolder': { const D = U.dm; try { const r = await api('GET', `/api/dm/${encodeURIComponent(D.user)}?before=${D.msgs[0].id}`); D.msgs = [...r.messages, ...D.msgs]; D.hasMore = r.hasMore; const el = document.getElementById('dmlist'); if (el) el.innerHTML = dmHtml(D); } catch (err) { toast(err.message, true); } return; }
    case 'rmphoto': return void act('/api/account/photo', { photo: null });
    case 'start': { const subject = d.with ? U.draft : ''; U.ask = false; U.draft = ''; showDua(); return void act('/api/timer/start', { subject }); }
    case 'stop': return void act('/api/timer/stop');
    case 'target': return void act('/api/targets', { target: v.target + Number(d.d) });
    case 'wtarget': return void act('/api/targets', { wtarget: v.wtarget + Number(d.d) });
    case 'look': return void act('/api/look', { look: { [d.k]: d.k === 'glasses' ? d.v === 'yes' : d.v } });
    case 'buy': return void act('/api/buy', { id: d.id });
    case 'equip': return void act('/api/equip', { id: d.id });
    case 'feed': return void act('/api/feed', { id: d.id });
    case 'mopen': U.manualOpen = true; return render();
    case 'mclose': U.manualOpen = false; U.edit = null; U.mH = U.mM = U.mSubj = ''; return render();
    case 'mday': U.mDay = d.v; return render();
    case 'msave': {
      const hours = num(U.mH), minutes = num(U.mM);
      const body = { hours, minutes, subject: U.mSubj };
      if (U.edit) { const id = U.edit.id; const r = await act(`/api/manual/${id}/edit`, body); if (r) { U.edit = null; U.mH = U.mM = U.mSubj = ''; render(); } return; }
      const r = await act('/api/manual', { ...body, dayOffset: Number(U.mDay) });
      if (r) { U.mH = U.mM = U.mSubj = ''; render(); }
      return;
    }
    case 'medit': { const m = v.manual.find(x => String(x.id) === d.id); if (!m) return; const mins = Math.round(m.ms / 60000); U.manualOpen = true; U.edit = { id: m.id, day: m.day }; U.mH = String(Math.floor(mins / 60)); U.mM = String(mins % 60); U.mSubj = m.subject; U.del = ''; render(); window.scrollTo(0, document.body.scrollHeight / 3); return; }
    case 'mdel': if (U.del !== d.id) { U.del = d.id; return render(); } U.del = ''; return void act(`/api/manual/${d.id}/delete`);
    case 'copylink': try { await navigator.clipboard.writeText(d.v); toast('اتنسخ اللينك.'); } catch { toast(d.v); } return;
    case 'restore': {
      let backup;
      try { backup = JSON.parse(U.rs.trim()); } catch { U.bkMsg = 'النص ده مش نسخة احتياطية صح. الصقه كله من غير ما تغير فيه حاجة.'; U.rsSure = false; return render(); }
      if (!U.rsSure) { U.rsSure = true; U.bkMsg = 'هتحط النسخة مكان بياناتك الحالية (بياناتك الحالية بتتحفظ في السيرفر). لو متأكد دوس تاني.'; return render(); }
      U.rsSure = false;
      const r = await act('/api/import', { backup });
      U.bkMsg = r ? 'اترجعت البيانات من النسخة الاحتياطية.' : ''; if (r) U.rs = ''; return render();
    }
    case 'dojoin': try { const r = await api('POST', '/api/groups/join', { code: S.route.code }); go(`/g/${r.id}`); } catch (err) { toast(err.message, true); } return;
    case 'older': { const G = U.group; try { const r = await api('GET', `/api/groups/${G.id}/messages?before=${G.msgs[0].id}`); G.msgs = [...r.messages, ...G.msgs]; G.hasMore = r.hasMore; drawChat(false); } catch (err) { toast(err.message, true); } return; }
    case 'delmsg': { const G = U.group; try { await api('POST', `/api/groups/${G.id}/messages/${d.id}/delete`, {}); const m = G.msgs.find(x => String(x.id) === d.id); if (m) { m.deleted = true; m.body = ''; m.photo = false; m.audio = false; } drawChat(false); } catch (err) { toast(err.message, true); } return; }
    case 'leave': { if (!confirm('تخرج من الجروب؟')) return; try { await api('POST', `/api/groups/${U.group.id}/leave`, {}); go('/groups'); } catch (err) { toast(err.message, true); } return; }
    case 'kick': { if (!confirm('تشيل العضو ده من الجروب؟')) return; try { await api('POST', `/api/groups/${U.group.id}/kick`, { userId: Number(d.id) }); await loadGroup(U.group.id, true); render(); } catch (err) { toast(err.message, true); } return; }
    case 'newcode': { if (!confirm('الكود القديم هيبطل يشتغل. تكمل؟')) return; try { await api('POST', `/api/groups/${U.group.id}/code`, {}); await loadGroup(U.group.id, true); render(); toast('اتغير الكود.'); } catch (err) { toast(err.message, true); } return; }
    case 'forgot': e.preventDefault(); U.forgot = true; U.err = ''; return render();
    case 'noforgot': U.forgot = false; U.err = ''; return render();
    case 'copyrc': try { await navigator.clipboard.writeText(U.recovery); toast('اتنسخ الكود.'); } catch { toast(U.recovery); } return;
    case 'rcdone': U.recovery = null; go(S.route.name === 'join' ? location.pathname : '/'); return;
    case 'theme': {
      const t = d.v === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', t);
      try { localStorage.setItem('theme', t); } catch {}
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', t === 'light' ? '#f4efec' : '#070b16');
      return render();
    }
    case 'tasknew': U.taskForm = true; render(); window.scrollTo(0, 0); return;
    case 'taskclose': U.taskForm = false; render(); return;
    case 'streaktoggle': { const k = S.route && S.route.name === 'profile' ? 'profile' : 'main'; S.ui.streakOpen = S.ui.streakOpen === k ? '' : k; return void render(true); }
    case 'taskdone': return void act('/api/tasks/done', { id: Number(d.id), done: d.done === '1' });
    case 'taskdel': return void act('/api/tasks/delete', { id: Number(d.id) });
    case 'logout': await api('POST', '/api/logout', {}); S.view = null; Object.assign(S.ui, { ask: false, manualOpen: false }); return go('/');
  }
});

// ---------- boot ----------
(async () => {
  try { S.cat = await api('GET', '/api/catalog'); } catch { $app.innerHTML = '<p class="loading">مش قادر يتصل بالسيرفر. جرب تاني.</p>'; return; }
  try { setView((await api('GET', '/api/me')).view); } catch { S.view = null; }
  go(location.pathname, false);
})();

// ----- profile photo: shrink in the browser, send a small JPEG -----
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('x')); i.src = url; });
    const N = 256, side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error('x');
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, N, N);
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, N, N);
    for (const q of [0.85, 0.7, 0.55]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 110000) return d; }
    throw new Error('big');
  } finally { URL.revokeObjectURL(url); }
}
document.addEventListener('change', async e => {
  if (!e.target.dataset?.photo) return;
  const file = e.target.files && e.target.files[0]; e.target.value = '';
  if (!file) return;
  if (!/^image\//.test(file.type)) return toast('الملف ده مش صورة. اختار صورة JPG أو PNG.', true);
  if (file.size > 15 * 1024 * 1024) return toast('الصورة كبيرة أوي (أكتر من ١٥ ميجا). اختار صورة أصغر.', true);
  let data;
  try { data = await shrinkPhoto(file); } catch { return toast('معرفتش أقرأ الصورة دي. جرّب صورة تانية.', true); }
  await act('/api/account/photo', { photo: data });
});

// Tap a chat photo to see it larger; tap anywhere to close.
function photoView(src) {
  document.getElementById('pv')?.remove();
  const o = document.createElement('div');
  o.id = 'pv'; o.className = 'pv';
  o.innerHTML = `<button class="pvx" aria-label="اقفل">✕</button><img src="${src}" alt="صورة">`;
  document.body.appendChild(o);
}
// Chat photos: longest side 1280, JPEG, shrunk until it fits comfortably.
async function shrinkChatPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('x')); i.src = url; });
    const MAX = 1280, sw = img.naturalWidth, sh = img.naturalHeight;
    if (!sw || !sh) throw new Error('x');
    const k = Math.min(1, MAX / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    for (const q of [0.82, 0.7, 0.6, 0.5]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 260000) return { photo: d, w, h }; }
    throw new Error('big');
  } finally { URL.revokeObjectURL(url); }
}
async function sendChatPhoto(kind, file, label) {
  if (!/^image\//.test(file.type)) return toast('الملف ده مش صورة. اختار صورة من الكاميرا أو المعرض.', true);
  if (file.size > 25 * 1024 * 1024) return toast('الصورة كبيرة أوي (أكتر من ٢٥ ميجا). اختار صورة أصغر.', true);
  let data;
  try { data = await shrinkChatPhoto(file); } catch { return toast('معرفتش أجهز الصورة دي. جرّب صورة تانية.', true); }
  label.classList.add('busy');
  try {
    if (kind === 'group') {
      const G = S.ui.group;
      if (!G) return;
      const r = await api('POST', `/api/groups/${G.id}/messages`, data);
      G.msgs.push(r.message); drawChat(true);
    } else {
      const D = S.ui.dm;
      if (!D || !D.peer) return;
      const r = await api('POST', `/api/dm/${encodeURIComponent(D.user)}`, data);
      D.msgs.push(r.message);
      const el = document.getElementById('dmlist'); if (el) { el.innerHTML = dmHtml(D); el.scrollTop = el.scrollHeight; }
    }
    toast('اتبعتت الصورة.');
  } catch (err) { toast(err.message, true); }
  finally { label.classList.remove('busy'); }
}
document.addEventListener('change', async e => {
  if (e.target.dataset?.qphoto) {
    const file = e.target.files && e.target.files[0]; e.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) return toast('الملف ده مش صورة.', true);
    const U = S.ui;
    let data;
    try { data = await shrinkChatPhoto(file); } catch { return toast('معرفتش أجهز الصورة دي. جرّب صورة تانية.', true); }
    U.quiz = { ...(U.quiz || {}), busy: true }; render();
    try {
      const r = await api('POST', '/api/quiz/photo', { photo: data.photo, title: U.qtitle || '', count: U.qcount || 8 });
      U.quiz = { ...(U.quiz || {}), busy: false, list: null }; U.qtitle = '';
      toast(`الكويز جاهز: ${r.count} سؤال`);
      return go(`/quiz/${r.id}`);
    } catch (err) { U.quiz = { ...(U.quiz || {}), busy: false }; render(); return toast(err.message, true); }
  }
  const kind = e.target.dataset?.msgphoto;
  if (!kind) return;
  const file = e.target.files && e.target.files[0]; e.target.value = '';
  if (!file) return;
  await sendChatPhoto(kind, file, e.target.closest('label') || document.body);
});

// ----- voice notes: record in the browser and send a small audio clip -----
let rec = null;
function paintRec(kind, on) {
  document.querySelectorAll(`.micbtn[data-kind="${kind}"]`).forEach(b => {
    b.classList.toggle('rec', on);
    b.setAttribute('aria-label', on ? 'اقفل وابعت التسجيل' : 'سجل صوت');
    b.innerHTML = on ? stopIcon : micIcon;
  });
  const form = document.querySelector(`form[data-form="${kind === 'group' ? 'chat' : 'dmsend'}"]`);
  if (!form) return;
  const inp = form.querySelector('input[name=body]');
  if (inp) inp.placeholder = on ? 'بتسجل… دوس المايك عشان تبعت' : 'اكتب رسالة';
  let x = form.querySelector('.reccancel');
  if (on && !x) {
    x = document.createElement('button'); x.type = 'button'; x.className = 'photobtn reccancel';
    x.setAttribute('data-action', 'reccancel'); x.setAttribute('aria-label', 'إلغاء التسجيل'); x.textContent = '✕';
    form.insertBefore(x, form.querySelector('.micbtn'));
  }
  if (!on && x) x.remove();
}
function finishRec() {
  const r = rec; rec = null;
  clearInterval(r.timer); clearTimeout(r.cap);
  try { r.stream.getTracks().forEach(t => t.stop()); } catch {}
  paintRec(r.kind, false);
  if (r.cancel) return;
  const ms = Date.now() - r.t0;
  const parts = r.chunks.filter(c => c && c.size);
  const size = parts.reduce((a, c) => a + c.size, 0);
  if (!size) return toast('التسجيل طلع فاضي. جرّب تسجل تاني، واتكلم بعد ما المايك يبدأ.', true);
  if (ms < 900) return toast('التسجيل قصير أوي، دوس واتكلم شوية.', true);
  if (size > 1700000) return toast('التسجيل طويل أوي. خليه دقيقتين بالكتير.', true);
  // iPhone Safari says audio/mp4, Android and desktop Chrome say webm. Read the
  // first bytes so the type we send is the type the audio really is.
  readHead(parts[0]).then(tag => {
    const type = sniffAudioType(tag) || r.mime || 'audio/mp4';
    const blob = new Blob(parts, { type });
    const fr = new FileReader();
    fr.onload = () => {
      const clean = String(fr.result).replace(/^data:([^;,]+)(;[^,]*)?;base64,/, (m0, mime) => 'data:' + mime + ';base64,');
      sendVoice(r.kind, clean, ms);
    };
    fr.onerror = () => toast('مقدرناش نجهز التسجيل.', true);
    fr.readAsDataURL(blob);
  });
}
function readHead(blob) {
  return blob.slice(0, 12).arrayBuffer().then(b => new Uint8Array(b)).catch(() => null);
}
function sniffAudioType(b) {
  if (!b || b.length < 12) return null;
  const s = i => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  if (s(4) === 'ftyp') return 'audio/mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (s(0) === 'OggS') return 'audio/ogg';
  if (s(0) === 'ID3') return 'audio/mpeg';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (s(0) === 'RIFF') return 'audio/wav';
  return null;
}
function stopRec(send) {
  if (!rec) return;
  rec.cancel = !send;
  // Safari only hands over the audio on stop, and sometimes gives an empty first
  // chunk, so ask for the last piece before stopping.
  if (send) { try { rec.mr.requestData(); } catch {} }
  try { rec.mr.stop(); } catch { finishRec(); }
}
async function startRec(kind) {
  if (rec) return stopRec(true);
  if (!navigator.mediaDevices || !window.MediaRecorder) return toast('المتصفح ده مش بيدعم التسجيل. جرب سفاري أو كروم حديث.', true);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) {
    const no = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    return toast(no ? 'المايك مش مسموح بيه. اسمح بالمايك من إعدادات المتصفح وجرب تاني.' : 'مقدرناش نشغل المايك.', true);
  }
  // audio/mp4 first: iPhone Safari records only that, and every other browser can
  // play it. webm and ogg are the fallbacks for Android and desktop Chrome.
  const types = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg'];
  const supported = t => { try { return !!(window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)); } catch { return false; } };
  let mime = types.find(supported) || '';
  let mr;
  try { mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); }
  catch {
    try { mr = new MediaRecorder(stream); mime = ''; }
    catch { stream.getTracks().forEach(t => t.stop()); return toast('مقدرناش نبدأ التسجيل.', true); }
  }
  rec = { kind, mr, stream, chunks: [], t0: Date.now(), mime: (mr.mimeType || mime || '').split(';')[0] };
  mr.ondataavailable = ev => { if (ev.data && ev.data.size && rec) rec.chunks.push(ev.data); };
  mr.onstop = () => finishRec();
  // A one second timeslice keeps the chunks coming; on iOS the single chunk at stop
  // can arrive empty, and then the note would be sent with no sound in it.
  try { mr.start(1000); } catch { try { mr.start(); } catch { stream.getTracks().forEach(t => t.stop()); rec = null; return toast('مقدرناش نبدأ التسجيل.', true); } }
  rec.cap = setTimeout(() => stopRec(true), 120000);
  paintRec(kind, true);
}
async function sendVoice(kind, audio, ms) {
  try {
    if (kind === 'group') {
      const G = S.ui.group; if (!G) return;
      const r = await api('POST', `/api/groups/${G.id}/messages`, { audio, ms });
      G.msgs.push(r.message); drawChat(true);
    } else {
      const D = S.ui.dm; if (!D || !D.peer) return;
      const r = await api('POST', `/api/dm/${encodeURIComponent(D.user)}`, { audio, ms });
      D.msgs.push(r.message);
      const el = document.getElementById('dmlist'); if (el) { el.innerHTML = dmHtml(D); el.scrollTop = el.scrollHeight; }
    }
    toast('اتبعت التسجيل.');
  } catch (err) { toast(err.message, true); }
}

// ---------- friends and private chat ----------
function friendBtns(u, state, full) {
  const e = esc(u);
  if (state === 'none') return `<button class="small" data-action="fr-add" data-u="${e}">ضيف صاحب</button>`;
  if (state === 'sent') return `<span class="note">الطلب اتبعت</span><button class="small ghost" data-action="fr-remove" data-u="${e}">إلغاء الطلب</button>`;
  if (state === 'received') return `<button class="small primary" data-action="fr-yes" data-u="${e}">قبول</button><button class="small ghost" data-action="fr-no" data-u="${e}">رفض</button>`;
  if (state === 'friends') return `<a class="btn small" href="/m/${encodeURIComponent(u)}" data-link>رسالة</a>${full ? `<button class="small ghost" data-action="fr-remove" data-sure="1" data-u="${e}">شيل من الأصحاب</button>` : ''}`;
  return '';
}
const avatarOf = p => p.photoV ? `<img class="pimg" src="/api/photo/${encodeURIComponent(p.username)}?v=${p.photoV}" alt="" width="44" height="44" style="width:44px;height:44px">` : (p.equip && p.look ? `<span class="pimg ava44" aria-hidden="true">${avatar(p.equip, p.look, 44)}</span>` : `<div class="pimg ph s44" aria-hidden="true">${SVG_PERSON}</div>`);
async function adminReload() {
  try { S.ui.admin = await api('GET', '/api/admin/users' + (S.ui.adminQ ? `?q=${encodeURIComponent(S.ui.adminQ)}` : '')); } catch (e) { toast(e.message, true); }
  if (S.route.name === 'admin') render();
}
function adminPage() {
  const A = S.ui.admin;
  if (!A) return '<p class="loading">جاري التحميل…</p>';
  if (A.error) return `<section class="card"><h2>الإدارة</h2><p>${esc(A.error)}</p><a class="btn" href="/" data-link>رجوع</a></section>`;
  const when = ms => ms ? esc(tfmt(ms)) : '—';
  const rows = A.users.map(u => {
    const tags = [u.owner ? '<i class="badge mut">owner</i>' : (u.admin ? '<i class="badge mut">أدمن</i>' : ''), u.blocked ? '<i class="badge">محظور</i>' : '', u.protectedUser ? '<i class="badge warn">محمي</i>' : ''].join(' ');
    const acts = [
      u.owner ? '' : u.blocked ? `<button class="small primary" data-action="adm-unblock" data-u="${esc(u.username)}">رفع الحظر</button>` : (u.admin || u.protectedUser ? '' : `<button class="small danger" data-action="adm-block" data-u="${esc(u.username)}">احظر</button>`),
      !u.owner ? `<button class="small ghost" data-action="adm-out" data-u="${esc(u.username)}">اطلع من كل الأجهزة</button>` : '',
      u.owner || u.id === A.me ? '' : (u.admin ? `<button class="small ghost" data-action="adm-revoke" data-u="${esc(u.username)}">شيل الأدمن</button>` : `<button class="small ghost" data-action="adm-grant" data-u="${esc(u.username)}">خليه أدمن</button>`),
    ].filter(Boolean).join(' ');
    return `<div class="prow"><a class="person" href="/u/${encodeURIComponent(u.username)}" data-link>${avatarOf({ username: u.username, displayName: u.displayName, photoV: 0 })}<div class="main"><b>${esc(u.displayName)} ${tags}</b><span class="note">@${esc(u.username)} · سجل ${when(u.joined)} · آخر نشاط ${when(u.lastAt)} · ${ar(u.groups)} جروب</span>${u.blocked && u.blockedReason ? `<span class="note">سبب الحظر: ${esc(u.blockedReason)}</span>` : ''}</div></a><div class="pact">${acts}</div></div>`;
  }).join('');
  return `<section class="card"><h2>الإدارة (${ar(A.users.length)})</h2>
    <form data-form="admsearch" class="chatform"><input type="search" name="q" maxlength="40" autocomplete="off" placeholder="دوّر بالاسم أو اليوزر" aria-label="دوّر" value="${esc(S.ui.adminQ || '')}"><button class="primary" type="submit">دوّر</button></form>
    <p class="note">الحظر بيقفل الحساب فورًا وبيطلّع صاحبه من كل الأجهزة. الحسابات المحمية والأدمنة مينفعش تتحظر.</p>
    ${rows || '<p class="note">مفيش نتايج.</p>'}
  </section>`;
}
function friendsPage() {
  const F = S.ui.fr;
  if (!F) return '<p class="loading">جاري التحميل…</p>';
  const search = peoplePage();
  const chatBtn = u => `<a class="iconbtn" href="/m/${encodeURIComponent(u)}" data-link aria-label="افتح الشات">${chatIcon}</a>`;
  const inc = F.incoming.map(p => `<div class="prow"><a class="person" href="/u/${encodeURIComponent(p.username)}" data-link>${avatarOf(p)}<div class="main"><b>${esc(p.displayName)}</b><span class="note">@${esc(p.username)} · عايز يبقى صاحبك</span></div></a><div class="pact">${friendBtns(p.username, 'received')}</div></div>`).join('');
  const fr = F.friends.map(p => `<div class="prow"><a class="person" href="/m/${encodeURIComponent(p.username)}" data-link>${avatarOf(p)}<div class="main"><b>${esc(p.displayName)}${p.unread ? ` <i class="badge">${ar(p.unread)}</i>` : ''}</b><span class="note">@${esc(p.username)}</span>${p.last ? `<span class="note lastmsg">${p.last.mine ? 'انت: ' : ''}${esc(p.last.body)}</span>` : '<span class="note">ابدأ المحادثة</span>'}</div></a>${chatBtn(p.username)}</div>`).join('');
  const out = F.outgoing.map(p => `<div class="prow"><a class="person" href="/u/${encodeURIComponent(p.username)}" data-link>${avatarOf(p)}<div class="main"><b>${esc(p.displayName)}</b><span class="note">@${esc(p.username)}</span></div></a><div class="pact">${friendBtns(p.username, 'sent')}</div></div>`).join('');
  return `${search}
  ${F.incoming.length ? `<section class="card"><h2>طلبات صداقة (${ar(F.incoming.length)})</h2>${inc}</section>` : ''}
  <section class="card"><h2>أصحابي (${ar(F.friends.length)})</h2>${fr || '<p class="note">لسه معندكش أصحاب. دوّر على حد فوق وابعتله طلب صداقة.</p>'}</section>
  ${F.outgoing.length ? `<section class="card"><h2>طلبات بعتّها</h2>${out}</section>` : ''}`;
}
function dmHtml(D) {
  if (!D.msgs.length) return '<p class="note">لسه مفيش رسايل. ابدأ الكلام.</p>';
  return (D.hasMore ? '<div class="actions"><button class="small" data-action="dmolder">رسايل أقدم</button></div>' : '') + D.msgs.map(m => {
    const editing = D.edit === m.id;
    const inner = m.deleted ? 'الرسالة دي اتمسحت'
      : editing ? `<form class="editform" data-form="dedit" data-id="${m.id}"><input type="text" name="body" maxlength="1000" value="${esc(m.body)}" autocomplete="off" aria-label="عدّل الرسالة"><button class="primary small" type="submit">حفظ</button><button class="ghost small" type="button" data-action="canceledit">إلغاء</button></form>`
      : m.photo ? photoTag(`/api/dm/photo/${m.id}`, m.w, m.h) + (m.body ? `<div class="pcap">${esc(m.body)}</div>` : '')
        : m.audio ? voiceTag(`/api/dm/audio/${m.id}`, m.ms) : esc(m.body);
    const acts = m.mine && !m.deleted && !editing ? `${!m.photo && !m.audio ? `<button class="ghost small" data-action="dedit" data-id="${m.id}">عدّل</button>` : ''}<button class="ghost small" data-action="dmmsgdel" data-id="${m.id}">امسح</button>` : '';
    return `<div class="msg${m.mine ? ' mine' : ''}${m.photo && !m.deleted ? ' hasphoto' : ''}${m.audio && !m.deleted ? ' hasvoice' : ''}"><div class="meta">${esc(tfmt(m.at))}${m.editedAt && !m.deleted ? ' · اتعدلت' : ''} ${acts}</div><div class="body${m.deleted ? ' gone' : ''}${m.photo && !m.deleted ? ' photobody' : ''}${m.audio && !m.deleted ? ' voicebody' : ''}">${inner}</div></div>`;
  }).join('');
}
function dmPage() {
  const D = S.ui.dm;
  if (!D || (!D.peer && !D.error)) return '<div class="chatfull"><p class="loading">جاري التحميل…</p></div>';
  if (D.error) return `<div class="chatfull"><div class="chead"><a class="iconbtn" href="/friends" data-link aria-label="رجوع للأصحاب">→</a><div class="gname"><h2>مش متاح</h2><p class="note">${esc(D.error)}</p></div></div><div class="actions"><a class="btn" href="/friends" data-link>الأصحاب</a> <a class="btn" href="/u/${encodeURIComponent(D.user)}" data-link>البروفايل</a></div></div>`;
  const p = D.peer;
  return `<div class="chatfull" data-dm="${esc(p.username)}"><div class="chead"><a class="iconbtn" href="/friends" data-link aria-label="رجوع للأصحاب">→</a><a class="gname" href="/u/${encodeURIComponent(p.username)}" data-link><h2>${esc(p.displayName)}</h2><p class="note">@${esc(p.username)} · محادثة خاصة بينكم انتم الاتنين</p></a></div>
    <div id="dmlist" class="chatlist full" role="log" aria-live="polite">${dmHtml(D)}</div>
    <form data-form="dmsend" class="chatform full"><input type="text" name="body" maxlength="1000" autocomplete="off" placeholder="اكتب رسالة" aria-label="اكتب رسالة"><label class="photobtn" title="ابعت صورة" aria-label="ابعت صورة">${camIcon}<input type="file" accept="image/*" data-msgphoto="dm" hidden></label>${micBtn('dm')}<button class="primary" type="submit">ابعت</button></form></div>`;
}
function drawBadge() {
  const el = document.getElementById('msgbadge'); if (!el) return;
  el.hidden = !S.unread; el.textContent = ar(S.unread || 0);
}
async function refreshBadge() {
  if (!S.view) return;
  try { S.unread = (await api('GET', '/api/friends/badge')).total; drawBadge(); } catch {}
}
async function friendAct(url, body, sure) {
  if (sure && !confirm('تشيله من الأصحاب؟ الشات بينكم هيتقفل لحد ما تبقوا أصحاب تاني.')) return;
  try { const r = await api('POST', url, body); if (r.message) toast(r.message); } catch (err) { toast(err.message, true); }
  go(location.pathname, false); refreshBadge();
}
async function refreshSearch() {
  const q = (S.ui.q || '').trim();
  try { S.ui.people = q.length >= 2 ? await api('GET', `/api/search?q=${encodeURIComponent(q)}`) : { results: [], short: true }; } catch { S.ui.people = { results: [], short: true }; }
}
let dmBusy = false;
async function pollDm() {
  const D = S.ui.dm;
  if (S.route?.name !== 'dm' || !D || !D.peer || document.hidden || dmBusy) return;
  dmBusy = true;
  try {
    const last = D.msgs.length ? D.msgs[D.msgs.length - 1].id : 0;
    const r = await api('GET', `/api/dm/${encodeURIComponent(D.user)}?after=${last}`);
    if (S.ui.dm === D && r.messages.length) { D.msgs.push(...r.messages); const el = document.getElementById('dmlist'); if (el) { el.innerHTML = dmHtml(D); el.scrollTop = el.scrollHeight; } refreshBadge(); }
  } catch (e) { if (e.status === 403 || e.status === 404) { S.ui.dm = { user: D.user, error: e.message }; render(); } }
  dmBusy = false;
}
setInterval(pollDm, 4000);
setInterval(async () => {
  if (document.hidden || !S.view) return;
  if (S.route?.name === 'friends') { if (document.activeElement?.id === 'q') return; try { S.ui.fr = await api('GET', '/api/friends'); S.unread = S.ui.fr.badge; await refreshSearch(); if (S.route.name === 'friends' && document.activeElement?.id !== 'q') { const y = window.scrollY; render(); window.scrollTo(0, y); } } catch {} }
  else refreshBadge();
}, 20000);

// ----- public "studying now": tick every second, refetch gently -----
setInterval(() => {
  const base = Date.now() + (S.skew || 0);
  document.querySelectorAll('.live[data-since]').forEach(el => { el.textContent = clock(Math.max(0, base - Number(el.dataset.since))); });
}, 1000);
let pubBusy = false;
setInterval(async () => {
  if (document.hidden || pubBusy) return;
  const n = S.route?.name;
  if (n !== 'profile') return;
  pubBusy = true;
  try {
    {
      const pv = (await api('GET', `/api/profile/${encodeURIComponent(S.route.user)}`)).view;
      if (S.route.name === 'profile' && S.ui.profile && !S.ui.profile.error) { S.ui.profile = pv; render(); }
    }
  } catch {}
  pubBusy = false;
}, 20000);
