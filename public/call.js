// Live study call: WebRTC mesh, signalling by light polling. Loaded only when someone joins a call.
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }] };
const AR = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let st = null;
export const inCall = () => !!st;

async function post(path, body, keepalive) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), credentials: 'same-origin', keepalive: !!keepalive });
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(j.error || 'حصلت مشكلة.'); e.status = r.status; throw e; }
  return j;
}
async function get(path) {
  const r = await fetch(path, { credentials: 'same-origin' });
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(j.error || 'حصلت مشكلة.'); e.status = r.status; throw e; }
  return j;
}

function overlay() {
  const el = document.createElement('div');
  el.className = 'callroot'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'مكالمة مذاكرة');
  el.innerHTML = `<div class="callbar"><b>مكالمة المذاكرة</b><span class="note" id="callnote"></span></div>
    <div class="callgrid" id="callgrid"></div>
    <div class="callmsg" id="callmsg" role="status" aria-live="polite"></div>
    <div class="callctl"><button id="cmic" type="button" aria-pressed="false">اقفل المايك</button><button id="ccam" type="button" aria-pressed="false">اقفل الكاميرا</button><button id="cflip" type="button" title="اقلب الكاميرا">اقلب الكاميرا</button><button id="cleave" type="button" class="danger">اخرج</button></div>`;
  document.body.appendChild(el);
  return el;
}
const note = t => { const e = st && st.root.querySelector('#callmsg'); if (e) e.textContent = t || ''; };

function tileFor(uid, name, self) {
  let t = st.root.querySelector(`[data-uid="${uid}"]`);
  if (t) return t;
  t = document.createElement('div'); t.className = 'tile' + (self ? ' self' : ''); t.dataset.uid = uid;
  t.innerHTML = `<video playsinline autoplay ${self ? 'muted' : ''}></video><div class="tname">${esc(name)}${self ? ' (انت)' : ''}</div><div class="tflags"></div><div class="tstat"></div>`;
  st.root.querySelector('#callgrid').appendChild(t);
  return t;
}
function setFlags(uid, s) {
  const t = st.root.querySelector(`[data-uid="${uid}"]`); if (!t) return;
  t.querySelector('.tflags').textContent = (s.mic === false ? '🔇 ' : '') + (s.cam === false ? '📷 مقفولة' : '');
  t.classList.toggle('nocam', s.cam === false);
}
function setStat(uid, text) { const t = st && st.root.querySelector(`[data-uid="${uid}"] .tstat`); if (t) t.textContent = text || ''; }
function count() { const n = st.pcs.size + 1; const e = st.root.querySelector('#callnote'); if (e) e.textContent = `${AR(n)} في المكالمة`; }

const sendSig = (to, data) => post(`/api/groups/${st.gid}/call/signal`, { to, data }).catch(() => {});
const sendState = to => sendSig(to, { t: 'state', mic: st.mic, cam: st.cam });

function makePc(peer) {
  const pc = new RTCPeerConnection(ICE);
  const e = { pc, seq: peer.seq, name: peer.displayName, pending: [], connected: false, timer: null };
  st.pcs.set(peer.userId, e);
  const tile = tileFor(peer.userId, peer.displayName, false);
  setStat(peer.userId, 'بيتوصّل…');
  for (const tr of st.stream.getTracks()) pc.addTrack(tr, st.stream);
  pc.ontrack = ev => { const v = tile.querySelector('video'); if (v.srcObject !== ev.streams[0]) { v.srcObject = ev.streams[0]; v.play?.().catch(() => {}); } };
  pc.onicecandidate = ev => { if (ev.candidate) sendSig(peer.userId, { t: 'candidate', c: ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate }); };
  const fail = () => { if (st && st.pcs.get(peer.userId) === e && !e.connected) setStat(peer.userId, `مقدرناش نتوصل بـ ${peer.displayName}. غالبا شبكتك أو شبكته بتمنع الاتصال المباشر (زي واي فاي الشغل أو الجامعة). جرب شبكة تانية.`); };
  e.timer = setTimeout(fail, 20000);
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') { e.connected = true; clearTimeout(e.timer); setStat(peer.userId, ''); sendState(peer.userId); }
    else if (pc.connectionState === 'failed') { e.connected = false; fail(); setStat(peer.userId, `الاتصال بـ ${peer.displayName} فشل. غالبا شبكتك أو شبكته بتمنع الاتصال المباشر. جرب شبكة تانية.`); }
    else if (pc.connectionState === 'disconnected') setStat(peer.userId, 'الاتصال ضعيف…');
  };
  count();
  return e;
}
function dropPeer(uid) {
  const e = st.pcs.get(uid); if (!e) return;
  clearTimeout(e.timer); try { e.pc.close(); } catch {}
  st.pcs.delete(uid);
  st.root.querySelector(`[data-uid="${uid}"]`)?.remove();
  count();
}
async function callPeer(peer) {
  const e = makePc(peer);
  try {
    const offer = await e.pc.createOffer();
    await e.pc.setLocalDescription(offer);
    await sendSig(peer.userId, { t: 'offer', sdp: e.pc.localDescription.sdp });
  } catch { setStat(peer.userId, 'حصلت مشكلة في بدء الاتصال.'); }
}
async function onSignal(m) {
  if (!st) return;
  const d = m.data;
  if (d.t === 'state') return setFlags(m.from, d);
  const known = st.peers.get(m.from);
  if (d.t === 'offer') {
    if (!known) return;
    if (st.pcs.has(m.from) && st.pcs.get(m.from).seq !== m.seq) dropPeer(m.from);
    let e = st.pcs.get(m.from);
    if (!e) { e = makePc({ userId: m.from, displayName: known.displayName, seq: m.seq }); e.pending = st.early.get(m.from) || []; st.early.delete(m.from); }
    try {
      await e.pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
      for (const c of e.pending.splice(0)) await e.pc.addIceCandidate(c).catch(() => {});
      const ans = await e.pc.createAnswer();
      await e.pc.setLocalDescription(ans);
      await sendSig(m.from, { t: 'answer', sdp: e.pc.localDescription.sdp });
    } catch { setStat(m.from, 'حصلت مشكلة في الاتصال.'); }
  } else if (d.t === 'answer') {
    const e = st.pcs.get(m.from); if (!e) return;
    try { await e.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp }); for (const c of e.pending.splice(0)) await e.pc.addIceCandidate(c).catch(() => {}); } catch {}
  } else if (d.t === 'candidate') {
    if (!d.c) return;
    const e = st.pcs.get(m.from);
    if (!e) { if (known) { const a = st.early.get(m.from) || []; a.push(d.c); st.early.set(m.from, a.slice(-40)); } return; }
    if (e.pc.remoteDescription) e.pc.addIceCandidate(d.c).catch(() => {}); else e.pending.push(d.c);
  }
}
function syncPeers(list) {
  const cur = new Map(list.map(p => [p.userId, p]));
  st.peers = cur;
  for (const uid of [...st.pcs.keys()]) {
    const p = cur.get(uid), e = st.pcs.get(uid);
    if (!p || p.seq !== e.seq) dropPeer(uid);
  }
  for (const p of list) if (!st.pcs.has(p.userId) && p.seq < st.seq) callPeer(p); // the newer person calls the older one
  count();
}
async function loop() {
  if (!st) return;
  const s = st;
  try {
    const r = await get(`/api/groups/${s.gid}/call/poll`);
    s.fails = 0;
    if (st !== s) return;
    syncPeers(r.peers);
    for (const m of r.signals) await onSignal(m);
  } catch (e) {
    if (st !== s) return;
    if (e.status === 410 || e.status === 403 || e.status === 401) return end(e.status === 403 ? 'انت مش عضو في الجروب ده.' : 'خرجت من المكالمة.');
    if (++s.fails >= 6) return end('النت فصل عندك فالمكالمة اتقفلت.');
    note('الاتصال بالسيرفر ضعيف…');
  }
  if (st === s) { if (s.fails === 0) note(s.peers.size ? '' : 'انت لوحدك دلوقتي. استنى حد من الجروب يدخل.'); s.timer = setTimeout(loop, 1500); }
}

function stopMedia() {
  if (!st) return;
  for (const tr of st.stream ? st.stream.getTracks() : []) { try { tr.stop(); } catch {} }
  for (const e of st.pcs.values()) { clearTimeout(e.timer); try { e.pc.close(); } catch {} }
  st.pcs.clear();
  try { st.wake && st.wake.release(); } catch {}
}
function end(msg) {
  if (!st) return;
  const s = st; clearTimeout(s.timer);
  stopMedia();
  fetch(`/api/groups/${s.gid}/call/leave`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', credentials: 'same-origin', keepalive: true }).catch(() => {});
  s.root.remove();
  window.removeEventListener('pagehide', s.onHide);
  st = null;
  if (msg && s.onEnd) s.onEnd(msg);
}
export function leaveCall() { end(); }

function mediaError(e) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.RTCPeerConnection) return 'المتصفح ده مش بيدعم المكالمات. جرب سفاري أو كروم حديث.';
  if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) return 'الكاميرا والمايك مش مسموح بيهم. اسمح بيهم من إعدادات المتصفح وجرب تاني.';
  if (e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')) return 'مفيش كاميرا أو مايك شغالين على الجهاز ده.';
  if (e && e.name === 'NotReadableError') return 'الكاميرا أو المايك مستخدمين في برنامج تاني. اقفله وجرب تاني.';
  return 'مقدرناش نشغل الكاميرا والمايك.';
}

export async function startCall(gid, myName, onEnd) {
  if (st) return;
  st = { gid, pcs: new Map(), peers: new Map(), early: new Map(), mic: true, cam: true, fails: 0, onEnd, seq: 0, stream: null, root: null, facing: 'user' };
  const s = st;
  s.root = overlay();
  s.onHide = () => { try { navigator.sendBeacon(`/api/groups/${gid}/call/leave`, new Blob(['{}'], { type: 'application/json' })); } catch {} stopMedia(); };
  window.addEventListener('pagehide', s.onHide);
  note('بنجهز الكاميرا والمايك…');
  s.root.querySelector('#cleave').onclick = () => end();
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.RTCPeerConnection) throw new Error('unsupported');
    try { s.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } }); }
    catch (e1) {
      if (e1 && e1.name === 'NotAllowedError') throw e1;
      s.stream = await navigator.mediaDevices.getUserMedia({ audio: true }); s.cam = false;
    }
  } catch (e) { if (st !== s) return; const m = mediaError(e); end(m); return; }
  if (st !== s) { for (const t of s.stream.getTracks()) t.stop(); return; }
  const me = tileFor('me', myName || 'انت', true);
  me.querySelector('video').srcObject = s.stream;
  setFlags('me', { cam: s.cam, mic: true });
  const mic = s.root.querySelector('#cmic'), cam = s.root.querySelector('#ccam'), flip = s.root.querySelector('#cflip');
  const refresh = () => {
    mic.textContent = s.mic ? 'اقفل المايك' : 'افتح المايك'; mic.setAttribute('aria-pressed', String(!s.mic)); mic.classList.toggle('off', !s.mic);
    cam.textContent = s.cam ? 'اقفل الكاميرا' : 'افتح الكاميرا'; cam.setAttribute('aria-pressed', String(!s.cam)); cam.classList.toggle('off', !s.cam);
    cam.disabled = !s.stream.getVideoTracks().length;
    if (flip) flip.hidden = !s.stream.getVideoTracks().length;
    setFlags('me', { mic: s.mic, cam: s.cam });
  };
  for (const tr of s.stream.getVideoTracks()) tr.enabled = s.cam;
  mic.onclick = () => { s.mic = !s.mic; for (const tr of s.stream.getAudioTracks()) tr.enabled = s.mic; refresh(); for (const uid of s.pcs.keys()) sendState(uid); };
  cam.onclick = () => { s.cam = !s.cam; for (const tr of s.stream.getVideoTracks()) tr.enabled = s.cam; refresh(); for (const uid of s.pcs.keys()) sendState(uid); };
  if (flip) flip.onclick = async () => {
    if (s !== st) return;
    const next = s.facing === 'user' ? 'environment' : 'user';
    flip.disabled = true;
    try {
      const stream2 = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: { ideal: next } } });
      const nt = stream2.getVideoTracks()[0];
      if (!nt) throw new Error('nocam');
      const old = s.stream.getVideoTracks()[0];
      if (old) { s.stream.removeTrack(old); old.stop(); }
      nt.enabled = s.cam;
      s.stream.addTrack(nt);
      s.facing = next;
      const me = s.root.querySelector('[data-uid="me"] video');
      if (me) { me.srcObject = null; me.srcObject = s.stream; me.play?.().catch(() => {}); }
      for (const e of s.pcs.values()) {
        const sender = e.pc.getSenders().find(x => x.track && x.track.kind === 'video');
        if (sender) await sender.replaceTrack(nt);
      }
      note('');
    } catch (e) {
      note('مقدرناش نقلب الكاميرا على الجهاز ده.');
    }
    flip.disabled = false;
    refresh();
  };
  refresh();
  try {
    const j = await post(`/api/groups/${gid}/call/join`);
    if (st !== s) { post(`/api/groups/${gid}/call/leave`).catch(() => {}); return; }
    s.seq = j.seq; s.me = j.me;
    note('');
    syncPeers(j.peers);
    if (!j.peers.length) note('انت لوحدك دلوقتي. استنى حد من الجروب يدخل.');
    try { if (navigator.wakeLock) s.wake = await navigator.wakeLock.request('screen'); } catch {}
    s.timer = setTimeout(loop, 800);
  } catch (e) { if (st !== s) return; end(e.message || 'مقدرناش ندخل المكالمة.'); }
}
