// Live study call signalling. Media goes directly between browsers (WebRTC).
// The server only relays small setup messages, and keeps everything in memory.
const MAX_PEOPLE = 6, STALE_MS = 25000, RECHECK_MS = 15000, MAX_SIGNAL_BYTES = 16000, MAX_QUEUE = 300;

export function mountCalls({ app, wrap, needUser, membership, db, limit, HttpError, now }) {
  const rooms = new Map(); // groupId -> Map(userId -> participant)
  let seqCounter = 0;

  function room(gid) {
    const r = rooms.get(gid);
    if (!r) return null;
    const t = now();
    for (const [uid, p] of r) if (t - p.last > STALE_MS) r.delete(uid);
    if (!r.size) { rooms.delete(gid); return null; }
    return r;
  }
  const timer = setInterval(() => { for (const gid of [...rooms.keys()]) room(gid); }, 60000);
  timer.unref?.();
  const listOf = (r, except) => [...r.values()].filter(p => p.userId !== except).map(p => ({ userId: p.userId, displayName: p.name, seq: p.seq }));

  app.get('/api/groups/:id/call', wrap(async (req, res) => {
    const uid = await needUser(req);
    const g = await membership(db.query, req.params.id, uid);
    const r = room(g.id);
    res.json({ count: r ? r.size : 0, max: MAX_PEOPLE });
  }));

  app.post('/api/groups/:id/call/join', wrap(async (req, res) => {
    const uid = await needUser(req);
    limit(`calljoin:${uid}`, 20, 60000);
    const g = await membership(db.query, req.params.id, uid);
    const [u] = await db.query('SELECT display_name, username FROM users WHERE id = $1', [uid]);
    let r = room(g.id);
    if (!r) { r = new Map(); rooms.set(g.id, r); }
    if (!r.has(uid) && r.size >= MAX_PEOPLE) throw new HttpError(409, `المكالمة مليانة. أقصى عدد ${MAX_PEOPLE} أشخاص.`);
    const p = { userId: uid, name: u.display_name || u.username, seq: ++seqCounter, last: now(), checked: now(), queue: [] };
    r.set(uid, p);
    res.json({ me: uid, seq: p.seq, peers: listOf(r, uid) });
  }));

  app.get('/api/groups/:id/call/poll', wrap(async (req, res) => {
    const uid = await needUser(req);
    const gid = Number(req.params.id);
    const r = room(gid), p = r && r.get(uid);
    if (!p) throw new HttpError(410, 'انت مش في المكالمة.');
    if (now() - p.checked > RECHECK_MS) {
      try { await membership(db.query, gid, uid); } catch (e) { r.delete(uid); throw new HttpError(403, 'انت مش عضو في الجروب ده.'); }
      p.checked = now();
    }
    p.last = now();
    const signals = p.queue; p.queue = [];
    res.json({ peers: listOf(r, uid), signals });
  }));

  app.post('/api/groups/:id/call/signal', wrap(async (req, res) => {
    const uid = await needUser(req);
    limit(`callsig:${uid}`, 600, 60000);
    const gid = Number(req.params.id);
    const r = room(gid), p = r && r.get(uid);
    if (!p) throw new HttpError(410, 'انت مش في المكالمة.');
    const to = Number(req.body.to), data = req.body.data;
    const target = r.get(to);
    if (!target || to === uid) return res.json({ ok: false });
    if (!data || typeof data !== 'object' || !['offer', 'answer', 'candidate', 'state'].includes(data.t)) throw new HttpError(400, 'رسالة غلط.');
    if (JSON.stringify(data).length > MAX_SIGNAL_BYTES) throw new HttpError(400, 'الرسالة كبيرة.');
    if (target.queue.length >= MAX_QUEUE) target.queue.shift();
    target.queue.push({ from: uid, seq: p.seq, data });
    res.json({ ok: true });
  }));

  app.post('/api/groups/:id/call/leave', wrap(async (req, res) => {
    const uid = await needUser(req);
    const r = room(Number(req.params.id));
    if (r) r.delete(uid);
    res.json({ ok: true });
  }));

  return { count: gid => { const r = room(gid); return r ? r.size : 0; } };
}
