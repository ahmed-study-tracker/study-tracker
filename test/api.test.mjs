import test from 'node:test';
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory'; process.env.REGISTER_LIMIT_PER_HOUR = '1000';
const { openDb } = await import('../db.js');
const { createApp, setSkew } = await import('../server.js');
const db = await openDb();
const app = await createApp(db);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

class Client {
  cookie = '';
  async call(method, url, body) {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, json };
  }
  post(u, b = {}) { return this.call('POST', u, b); }
  get(u) { return this.call('GET', u); }
}
const reg = async (name, pw = 'password123') => { const c = new Client(); const r = await c.post('/api/register', { username: name, password: pw, displayName: name, tz: 'Africa/Cairo' }); assert.equal(r.status, 200, JSON.stringify(r.json)); return c; };

test('auth basics and validation', async () => {
  const a = await reg('ahmed');
  assert.equal((await a.get('/api/me')).status, 200);
  assert.equal((await new Client().get('/api/me')).status, 401);
  assert.equal((await new Client().post('/api/register', { username: 'ahmed', password: 'password123' })).status, 409);
  assert.equal((await new Client().post('/api/register', { username: 'Bad Name', password: 'password123' })).status, 400);
  assert.equal((await new Client().post('/api/register', { username: 'okname', password: 'short' })).status, 400);
  assert.equal((await new Client().post('/api/login', { username: 'ahmed', password: 'wrongwrong' })).status, 401);
  assert.equal((await new Client().post('/api/login', { username: 'nosuchuser', password: 'wrongwrong' })).status, 401);
  const c = new Client();
  assert.equal((await c.post('/api/login', { username: 'AHMED', password: 'password123' })).status, 200);
  assert.equal((await c.post('/api/logout')).status, 200);
  assert.equal((await c.get('/api/me')).status, 401);
});

test('timer, earnings, shop, equip, food, targets', async () => {
  const a = await reg('timer1');
  setSkew(0);
  let r = await a.post('/api/timer/start', { subject: 'Pharma' });
  assert.equal(r.json.view.running.subject, 'Pharma');
  assert.equal((await a.post('/api/timer/start', {})).status, 400);
  setSkew(125 * 60000 + 30000); // 2h05m30s later
  r = await a.get('/api/me');
  assert.equal(r.json.view.earned, 125); // live earnings count
  r = await a.post('/api/timer/stop');
  assert.equal(r.json.view.running, null);
  assert.equal(r.json.view.earned, 125);
  assert.equal(r.json.view.todaySessions[0].subject, 'Pharma');
  setSkew(0);
  // buy
  assert.equal((await a.post('/api/buy', { id: 'pc' })).status, 400); // 900
  r = await a.post('/api/buy', { id: 'pillow' }); // 90
  assert.equal(r.json.view.balance, 35);
  assert.equal((await a.post('/api/buy', { id: 'pillow' })).status, 400);
  assert.equal((await a.post('/api/equip', { id: 'tee_red' })).status, 400); // not owned
  r = await a.post('/api/buy', { id: 'tee_white' }); // 90 > 35
  assert.equal(r.status, 400);
  // food: 35 left; bread 10, juice 12, foul 15 = 37 > 35
  r = await a.post('/api/feed', { id: 'bread' }); assert.equal(r.json.view.pet.foodToday, 10);
  r = await a.post('/api/feed', { id: 'juice' }); assert.equal(r.json.view.balance, 13);
  assert.equal((await a.post('/api/feed', { id: 'foul' })).status, 400);
  // targets and look
  r = await a.post('/api/targets', { target: 5.5, wtarget: 30 }); assert.equal(r.json.view.target, 5.5);
  assert.equal((await a.post('/api/targets', { target: 5.3 })).status, 400);
  r = await a.post('/api/look', { look: { skin: 'dark', glasses: true } }); assert.equal(r.json.view.look.skin, 'dark');
  assert.equal((await a.post('/api/look', { look: { skin: 'purple' } })).status, 400);
});

test('manual sessions: add, edit, delete, spend guard, soft delete', async () => {
  const a = await reg('manual1');
  let r = await a.post('/api/manual', { hours: 2, minutes: 0, subject: 'Path', dayOffset: 1 });
  assert.equal(r.status, 200);
  assert.equal(r.json.view.earned, 120);
  const id = r.json.view.manual[0].id;
  assert.equal((await a.post('/api/manual', { minutes: 5, dayOffset: 9 })).status, 400);
  await a.post('/api/manual', { minutes: 30, dayOffset: 0 });
  await a.post('/api/buy', { id: 'pillow' }); // 90
  // balance 60. cutting the 2h session to 10 min would make earned 40 < spent 90 -> blocked
  r = await a.post(`/api/manual/${id}/edit`, { minutes: 10, subject: 'x' });
  assert.equal(r.status, 400);
  r = await a.post(`/api/manual/${id}/edit`, { hours: 1, minutes: 30, subject: 'Path2' });
  assert.equal(r.status, 200); assert.equal(r.json.view.earned, 120);
  r = await a.post(`/api/manual/${id}/delete`);
  assert.equal(r.status, 400); // earned would be 30 < 90
  const [row] = await db.query('SELECT deleted_at FROM study_sessions WHERE id = $1', [id]);
  assert.equal(row.deleted_at, null);
  // another user cannot touch it
  const b = await reg('manual2');
  assert.equal((await b.post(`/api/manual/${id}/delete`)).status, 404);
});

test('death rules: one unfed day -> 50, second -> wipe incl. money, record untouched', async () => {
  const a = await reg('death1');
  setSkew(0);
  await a.post('/api/manual', { hours: 2, minutes: 0, subject: 'Pharma', dayOffset: 0 }); // earned 120
  await a.post('/api/buy', { id: 'pillow' }); // balance 30
  await a.post('/api/buy', { id: 'tee_white' }).catch(() => {});
  setSkew(24 * 3600000);
  let r = await a.get('/api/me');
  assert.equal(r.json.view.pet.health, 50);
  assert.equal(r.json.view.pet.strikes, 1);
  assert.equal(r.json.view.owned.length, 1);
  setSkew(48 * 3600000);
  r = await a.get('/api/me');
  const v = r.json.view;
  assert.equal(v.pet.health, 100); assert.equal(v.pet.strikes, 0); assert.equal(v.pet.resets, 1);
  assert.deepEqual(v.owned, []); assert.deepEqual(v.equip, {});
  assert.equal(v.balance, 0); assert.equal(v.earned, 120); assert.equal(v.spent.death, 30);
  assert.equal(v.allMs, 120 * 60000); assert.equal(v.days.length, 1);
  // new earnings start from zero
  const m = await a.post('/api/manual', { minutes: 20, dayOffset: 0 });
  assert.equal(m.json.view.balance, 20);
  setSkew(0);
});

test('fed day prevents strikes; several days away count as several misses', async () => {
  const a = await reg('fed1');
  setSkew(0);
  await a.post('/api/manual', { hours: 3, minutes: 0, dayOffset: 0 }); // 180
  for (const f of ['meat', 'chicken']) await a.post('/api/feed', { id: f }); // 60 + 45 = 105 >= 90
  let r = await a.get('/api/me');
  assert.equal(r.json.view.pet.fedToday, true);
  assert.equal((await a.post('/api/feed', { id: 'bread' })).status, 400);
  setSkew(24 * 3600000); // day closes fed
  r = await a.get('/api/me');
  assert.equal(r.json.view.pet.health, 100); assert.equal(r.json.view.pet.strikes, 0);
  setSkew(5 * 24 * 3600000); // 4 closed unfed days since: strike, death, strike, death
  r = await a.get('/api/me');
  assert.equal(r.json.view.pet.resets, 2);
  setSkew(0);
});

test('public profiles and isolation', async () => {
  const a = await reg('pub1'); const b = await reg('pub2');
  await a.post('/api/manual', { hours: 4, minutes: 15, subject: 'Parasitology', dayOffset: 0 });
  await a.post('/api/buy', { id: 'lamp' });
  const anon = new Client();
  let r = await anon.get('/api/profile/pub1');
  assert.equal(r.status, 200);
  const v = r.json.view;
  assert.equal(v.allMs, 255 * 60000);
  assert.equal(v.subjectsTotal[0].name, 'Parasitology');
  assert.deepEqual(v.owned, ['lamp']);
  assert.equal(typeof v.balance, 'number');
  assert.equal(v.manual, undefined); assert.equal(v.todaySessions, undefined);
  assert.ok(!JSON.stringify(r.json).includes('pw_hash'));
  assert.equal((await anon.get('/api/people')).status, 404);
  assert.equal((await anon.get('/api/search?q=pub')).status, 401);
  r = await a.get('/api/search?q=PUB');
  const names = r.json.results.map(p => p.username);
  assert.ok(names.includes('pub1') && names.includes('pub2'));
  assert.equal((await a.get('/api/search?q=pub1')).json.results[0].username, 'pub1');
  assert.deepEqual((await a.get('/api/search')).json.results, []);
  assert.deepEqual((await a.get('/api/search?q=p')).json.results, []);
  assert.deepEqual((await a.get('/api/search?q=%25')).json.results, []);
  assert.ok(!JSON.stringify(r.json).includes('hash'));
  // b's data is not a's
  assert.equal((await b.get('/api/me')).json.view.earned, 0);
  // anon cannot mutate
  assert.equal((await anon.post('/api/buy', { id: 'bed' })).status, 401);
  assert.equal((await anon.post('/api/timer/start', {})).status, 401);
  assert.equal((await anon.get('/api/export')).status, 401);
  assert.equal((await anon.get('/api/profile/nobody')).status, 404);
});

test('export and import (old backup format) never lose data', async () => {
  const a = await reg('imp1');
  await a.post('/api/manual', { hours: 1, minutes: 0, subject: 'Old', dayOffset: 0 });
  const exp = (await a.get('/api/export')).json;
  assert.equal(exp.app, 'study-timer-backup');
  const old = {
    app: 'study-timer-backup', v: 1, log: { '2026-11-30': 7200.4 }, sessions: { '2026-11-30': [[1796000000000, 1796003600000, 'Pharma'], [1796010000000, 1796013600000, 'Path', true]] },
    shop: { owned: ['bed', 'tee_red'], spent: 40, paid: { bed: 30, tee_red: 10 } }, pet: { health: 50, strikes: 1, checked: '2026-12-04', foodSpent: 12, meals: [['2026-12-04', 'juice', 12]], resets: 0, lastReset: '' },
    equip: { top: 'tee_red' }, look: { skin: 'tan', hairStyle: 'curly', hairColor: 'brown', beard: 'full', glasses: true, build: 'broad' }, target: 3, wtarget: 25, subject: '',
  };
  let r = await a.post('/api/import', { backup: old });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.view.earned, 120);
  assert.equal(r.json.view.look.hairStyle, 'curly'); assert.deepEqual(r.json.view.equip, { top: 'tee_red' });
  assert.equal(r.json.view.pet.strikes, 1);
  assert.equal((await a.post('/api/import', { backup: { app: 'nope' } })).status, 400);
  const snap = await db.query(`SELECT count(*)::int AS n FROM backups`);
  assert.ok(snap[0].n >= 1);
  const del = await db.query(`SELECT count(*)::int AS n FROM study_sessions WHERE deleted_at IS NOT NULL`);
  assert.ok(del[0].n >= 1); // old rows kept, soft-deleted
});

test('groups: create, join by code, status, chat history, isolation', async () => {
  const a = await reg('gown'), b = await reg('gmem'), c = await reg('gout');
  let r = await a.post('/api/groups', { name: 'دفعة الصيدلة', description: 'مذاكرة سوا' });
  assert.equal(r.status, 200); const gid = r.json.id;
  const info = (await a.get(`/api/groups/${gid}`)).json;
  assert.equal(info.group.isOwner, true); const code = info.group.code; assert.match(code, /^[A-Z2-9]{8}$/);
  // non-member sees nothing
  assert.equal((await c.get(`/api/groups/${gid}`)).status, 404);
  assert.equal((await c.get(`/api/groups/${gid}/messages`)).status, 404);
  assert.equal((await c.post(`/api/groups/${gid}/messages`, { body: 'hi' })).status, 404);
  assert.equal((await new Client().get(`/api/groups/${gid}`)).status, 401);
  assert.equal((await b.post('/api/groups/join', { code: 'NOPENOPE' })).status, 404);
  assert.equal((await b.get(`/api/groups/preview/${code}`)).json.name, 'دفعة الصيدلة');
  assert.equal((await b.post('/api/groups/join', { code: code.toLowerCase() })).status, 200);
  assert.equal((await b.post('/api/groups/join', { code })).status, 200); // idempotent
  // live status
  await b.post('/api/timer/start', { subject: 'Pharma' });
  await a.post('/api/manual', { hours: 1, minutes: 30, dayOffset: 0 });
  let g = (await a.get(`/api/groups/${gid}`)).json;
  assert.equal(g.members.length, 2);
  const mb = g.members.find(m => m.username === 'gmem'), ma = g.members.find(m => m.username === 'gown');
  assert.equal(mb.studying, true); assert.equal(mb.subject, 'Pharma');
  assert.equal(ma.studying, false); assert.equal(ma.todayMs, 90 * 60000);
  await b.post('/api/timer/stop');
  // chat
  r = await a.post(`/api/groups/${gid}/messages`, { body: 'يلا نذاكر <b>x</b>' }); assert.equal(r.status, 200);
  const m1 = r.json.message.id;
  await b.post(`/api/groups/${gid}/messages`, { body: 'تمام' });
  assert.equal((await a.post(`/api/groups/${gid}/messages`, { body: '   ' })).status, 400);
  let msgs = (await b.get(`/api/groups/${gid}/messages`)).json;
  assert.equal(msgs.messages.length, 2); assert.equal(msgs.messages[0].body, 'يلا نذاكر <b>x</b>'); assert.equal(msgs.messages[1].mine, true);
  const after = (await a.get(`/api/groups/${gid}/messages?after=${m1}`)).json; assert.equal(after.messages.length, 1);
  // only own message deleted by member; text hidden, row kept
  assert.equal((await b.post(`/api/groups/${gid}/messages/${m1}/delete`)).status, 403);
  assert.equal((await a.post(`/api/groups/${gid}/messages/${m1}/delete`)).status, 200);
  assert.equal((await b.get(`/api/groups/${gid}/messages`)).json.messages[0].deleted, true);
  const [row] = await db.query('SELECT body FROM group_messages WHERE id = $1', [m1]); assert.ok(row.body.length > 0);
  // kick and leave
  assert.equal((await b.post(`/api/groups/${gid}/kick`, { userId: 1 })).status, 403);
  assert.equal((await b.post(`/api/groups/${gid}/leave`)).status, 200);
  assert.equal((await b.get(`/api/groups/${gid}`)).status, 404);
  await b.post('/api/groups/join', { code });
  assert.equal((await a.post(`/api/groups/${gid}/kick`, { userId: mb.userId })).status, 200);
  assert.equal((await b.get(`/api/groups/${gid}`)).status, 404);
  // owner leaves: ownership passes on
  await c.post('/api/groups/join', { code });
  assert.equal((await a.post(`/api/groups/${gid}/leave`)).status, 200);
  assert.equal((await c.get(`/api/groups/${gid}`)).json.group.isOwner, true);
  // old code stops working after the owner rotates it
  const nc = (await c.post(`/api/groups/${gid}/code`)).json.code;
  assert.notEqual(nc, code);
  assert.equal((await b.post('/api/groups/join', { code })).status, 404);
  assert.equal((await c.get('/api/groups')).json.groups[0].members, 1);
});

test('password recovery with one-time code', async () => {
  const c = new Client();
  const r = await c.post('/api/register', { username: 'rec1', password: 'password123', tz: 'Africa/Cairo' });
  const code = r.json.recoveryCode; assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const o = new Client();
  assert.equal((await o.post('/api/recover', { username: 'rec1', code: 'AAAA-BBBB-CCCC', newPassword: 'newpassword1' })).status, 401);
  assert.equal((await o.post('/api/recover', { username: 'nouser', code, newPassword: 'newpassword1' })).status, 401);
  assert.equal((await o.post('/api/recover', { username: 'rec1', code, newPassword: 'short' })).status, 400);
  const ok = await o.post('/api/recover', { username: 'REC1', code: code.toLowerCase().replace(/-/g, ' '), newPassword: 'newpassword1' });
  assert.equal(ok.status, 200); assert.notEqual(ok.json.recoveryCode, code);
  assert.equal((await o.get('/api/me')).status, 200); // signed in after recovery
  assert.equal((await c.get('/api/me')).status, 401); // old sessions ended
  assert.equal((await new Client().post('/api/login', { username: 'rec1', password: 'password123' })).status, 401);
  assert.equal((await new Client().post('/api/login', { username: 'rec1', password: 'newpassword1' })).status, 200);
  assert.equal((await new Client().post('/api/recover', { username: 'rec1', code, newPassword: 'another12345' })).status, 401); // old code is dead
  const regen = await o.post('/api/account/recovery-code', { password: 'newpassword1' }); assert.equal(regen.status, 200);
  assert.equal((await o.post('/api/account/recovery-code', { password: 'wrong' })).status, 401);
});

test('rate limit on login and security headers', async () => {
  await reg('rl1');
  const c = new Client(); let last;
  for (let i = 0; i < 10; i++) last = await c.post('/api/login', { username: 'rl1', password: 'badbadbad' });
  assert.equal(last.status, 429);
  const h = await fetch(base + '/api/catalog');
  assert.ok(h.headers.get('content-security-policy'));
});

test.after(() => { server.close(); });

test('public studying-now status, with a cap for forgotten timers', async () => {
  const a = await reg('liveuser'); const v = new Client();
  await a.post('/api/timer/start', { subject: 'Anatomy' });
  const v2 = await reg('livevwr');
  const p1 = (await v2.get('/api/search?q=liveuser')).json;
  const me = p1.results.find(x => x.username === 'liveuser');
  assert.equal(me.running, true); assert.equal(me.subject, 'Anatomy'); assert.ok(me.since > 0); assert.ok(p1.now >= me.since);
  assert.equal((await v.get('/api/profile/liveuser')).json.view.running.subject, 'Anatomy');
  setSkew(17 * 3600000);
  try {
    const p2 = (await v2.get('/api/search?q=liveuser')).json.results.find(x => x.username === 'liveuser');
    assert.equal(p2.running, false); assert.equal(p2.since, null);
    assert.equal((await v.get('/api/profile/liveuser')).json.view.running, null);
  } finally { setSkew(0); }
  await a.post('/api/timer/stop', {});
  assert.equal((await v2.get('/api/search?q=liveuser')).json.results.find(x => x.username === 'liveuser').running, false);
});

test('friends and private chat: friends only, private, unread', async () => {
  const a = await reg('fra'), b = await reg('frb'), c = await reg('frc'), anon = new Client();
  assert.equal((await anon.get('/api/friends')).status, 401);
  assert.equal((await anon.get('/api/dm/fra')).status, 401);
  assert.equal((await b.post('/api/dm/fra', { body: 'hi' })).status, 403);
  assert.equal((await b.get('/api/dm/fra')).status, 403);
  assert.equal((await b.post('/api/friends/request', { username: 'nobodyhere' })).status, 404);
  assert.equal((await b.post('/api/friends/request', { username: 'frb' })).status, 400);
  assert.equal((await b.post('/api/friends/request', { username: 'fra' })).json.state, 'sent');
  assert.equal((await b.post('/api/friends/request', { username: 'fra' })).json.state, 'sent');
  assert.equal((await b.post('/api/dm/fra', { body: 'hi' })).status, 403);
  assert.equal((await a.get('/api/profile/frb')).json.view.friend, 'received');
  assert.equal((await b.get('/api/profile/fra')).json.view.friend, 'sent');
  assert.equal((await anon.get('/api/profile/fra')).json.view.friend, null);
  assert.equal((await a.get('/api/friends/badge')).json.requests, 1);
  assert.equal((await a.get('/api/search?q=frb')).json.results.find(p => p.username === 'frb').friend, 'received');
  assert.equal((await a.post('/api/friends/respond', { username: 'frb', accept: true })).json.state, 'friends');
  assert.equal((await c.post('/api/friends/respond', { username: 'fra', accept: true })).status, 400);
  assert.equal((await b.post('/api/dm/fra', { body: '  سلام <b>x</b>  ' })).status, 200);
  assert.equal((await b.post('/api/dm/fra', { body: '   ' })).status, 400);
  assert.equal((await a.get('/api/friends/badge')).json.unread, 1);
  const fl = (await a.get('/api/friends')).json;
  assert.equal(fl.friends[0].username, 'frb'); assert.equal(fl.friends[0].unread, 1); assert.equal(fl.friends[0].last.body, 'سلام <b>x</b>');
  const th = (await a.get('/api/dm/frb')).json;
  assert.equal(th.messages.length, 1); assert.equal(th.messages[0].mine, false);
  assert.equal((await a.get('/api/friends/badge')).json.unread, 0);
  assert.equal((await a.post('/api/dm/frb', { body: 'اهلا' })).status, 200);
  assert.equal((await b.get(`/api/dm/fra?after=${th.messages[0].id}`)).json.messages.length, 1);
  // outsiders cannot read or write the pair, and nothing leaks on public pages
  assert.equal((await c.get('/api/dm/fra')).status, 403);
  assert.equal((await c.post('/api/dm/fra', { body: 'x' })).status, 403);
  const pub = JSON.stringify((await anon.get('/api/profile/fra')).json) + JSON.stringify((await c.get('/api/search?q=fra')).json) + JSON.stringify((await c.get('/api/profile/fra')).json);
  assert.ok(!pub.includes('اهلا') && !pub.includes('سلام'));
  // decline and remove
  assert.equal((await c.post('/api/friends/request', { username: 'fra' })).json.state, 'sent');
  assert.equal((await a.post('/api/friends/respond', { username: 'frc', accept: false })).json.state, 'none');
  assert.equal((await a.get('/api/profile/frc')).json.view.friend, 'none');
  assert.equal((await a.post('/api/friends/remove', { username: 'frb' })).json.state, 'none');
  assert.equal((await b.post('/api/dm/fra', { body: 'still?' })).status, 403);
  assert.equal((await a.get('/api/friends')).json.friends.length, 0);
});

test('group call signalling: members only, relay, leave', async () => {
  const a = await reg('cla'), b = await reg('clb'), o = await reg('clo'), anon = new Client();
  const g = (await a.post('/api/groups', { name: 'call group' })).json;
  const code = (await a.get(`/api/groups/${g.id}`)).json.group.code;
  assert.equal((await b.post('/api/groups/join', { code })).status, 200);
  const base = `/api/groups/${g.id}/call`;
  assert.equal((await anon.post(`${base}/join`, {})).status, 401);
  assert.equal((await o.post(`${base}/join`, {})).status, 404);
  assert.equal((await o.get(`${base}/poll`)).status, 410);
  assert.equal((await o.post(`${base}/signal`, { to: 1, data: { t: 'offer', sdp: 'x' } })).status, 410);
  assert.equal((await o.get(base)).status, 404);
  const ja = (await a.post(`${base}/join`, {})).json;
  assert.deepEqual(ja.peers, []);
  const jb = (await b.post(`${base}/join`, {})).json;
  assert.equal(jb.peers.length, 1); assert.equal(jb.peers[0].userId, ja.me); assert.ok(jb.peers[0].seq < jb.seq);
  assert.equal((await a.get(`/api/groups/${g.id}`)).json.callCount, 2);
  assert.equal((await b.post(`${base}/signal`, { to: ja.me, data: { t: 'offer', sdp: 'v=0' } })).json.ok, true);
  assert.equal((await b.post(`${base}/signal`, { to: ja.me, data: { t: 'evil', sdp: 'v=0' } })).status, 400);
  assert.equal((await b.post(`${base}/signal`, { to: ja.me, data: { t: 'offer', sdp: 'x'.repeat(20000) } })).status, 400);
  assert.equal((await o.post(`${base}/signal`, { to: ja.me, data: { t: 'offer', sdp: 'v' } })).status, 410);
  const pa = (await a.get(`${base}/poll`)).json;
  assert.equal(pa.signals.length, 1); assert.equal(pa.signals[0].from, jb.me); assert.equal(pa.signals[0].data.t, 'offer');
  assert.equal((await a.get(`${base}/poll`)).json.signals.length, 0);
  assert.equal((await a.get(`${base}/poll`)).json.peers.length, 1);
  assert.equal((await b.post(`${base}/leave`, {})).status, 200);
  assert.equal((await a.get(`${base}/poll`)).json.peers.length, 0);
  assert.equal((await b.get(`${base}/poll`)).status, 410);
  assert.equal((await a.get(base)).json.count, 1);
});

test('photo messages: group members only, friends only, checked type and size', async () => {
  const a = await reg('pha'), b = await reg('phb'), out = await reg('phc'), anon = new Client();
  const jpeg = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200, 7)]).toString('base64');
  const gid = (await a.post('/api/groups', { name: 'جروب صور' })).json.id;
  const code = (await a.get(`/api/groups/${gid}`)).json.group.code;
  assert.equal((await b.post('/api/groups/join', { code })).status, 200);
  assert.equal((await out.post('/api/groups/join', { code })).status, 200);
  // empty, wrong type, oversized, broken image
  assert.equal((await a.post(`/api/groups/${gid}/messages`, {})).status, 400);
  assert.equal((await a.post(`/api/groups/${gid}/messages`, { photo: 'data:image/png;base64,AAAA' })).status, 400);
  assert.equal((await a.post(`/api/groups/${gid}/messages`, { photo: 'data:image/jpeg;base64,' + 'A'.repeat(400001) })).status, 400);
  assert.equal((await a.post(`/api/groups/${gid}/messages`, { photo: 'data:image/jpeg;base64,' + Buffer.alloc(50).toString('base64') })).status, 400);
  const sent = await a.post(`/api/groups/${gid}/messages`, { photo: jpeg, w: 800, h: 600 });
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  assert.equal(sent.json.message.photo, true); assert.equal(sent.json.message.w, 800); assert.equal(sent.json.message.h, 600);
  const mid = sent.json.message.id;
  // a caption can ride along with a photo
  const cap = await a.post(`/api/groups/${gid}/messages`, { photo: jpeg, body: 'شوف دي' });
  assert.equal(cap.status, 200); assert.equal(cap.json.message.body, 'شوف دي'); assert.equal(cap.json.message.photo, true);
  // the message list never carries the image bytes
  const list = JSON.stringify((await b.get(`/api/groups/${gid}/messages`)).json);
  assert.ok(!list.includes('base64') && list.length < 4000);
  // only members can fetch the bytes
  assert.equal((await anon.get(`/api/groups/${gid}/messages/${mid}/photo`)).status, 401);
  const other = await reg('phd');
  assert.equal((await other.get(`/api/groups/${gid}/messages/${mid}/photo`)).status, 404); // non-members see "not found"
  const got = await b.get(`/api/groups/${gid}/messages/${mid}/photo`);
  assert.equal(got.status, 200); assert.ok(String(got.json).length > 0);
  // deleting a message takes its photo away too
  assert.equal((await b.post(`/api/groups/${gid}/messages/${mid}/delete`)).status, 403); // only the sender or the owner
  assert.equal((await a.post(`/api/groups/${gid}/messages/${mid}/delete`)).status, 200);
  assert.equal((await b.get(`/api/groups/${gid}/messages/${mid}/photo`)).status, 404);
  // private photos: the two friends only
  assert.equal((await a.post('/api/friends/request', { username: 'phb' })).json.state, 'sent');
  assert.equal((await b.post('/api/friends/respond', { username: 'pha', accept: true })).json.state, 'friends');
  const dm = await a.post('/api/dm/phb', { photo: jpeg, w: 640, h: 480 });
  assert.equal(dm.status, 200); assert.equal(dm.json.message.photo, true); assert.equal(dm.json.message.w, 640);
  const dmid = dm.json.message.id;
  const thread = (await b.get('/api/dm/pha')).json;
  assert.equal(thread.messages.find(m => m.id === dmid).photo, true);
  assert.equal((await b.get(`/api/dm/photo/${dmid}`)).status, 200);
  assert.equal((await out.get(`/api/dm/photo/${dmid}`)).status, 404);
  assert.equal((await anon.get(`/api/dm/photo/${dmid}`)).status, 401);
  assert.equal((await b.post('/api/dm/pha', {})).status, 400);
});

test('voice notes: group members only, friends only, checked type and size', async () => {
  const a = await reg('voa'), b = await reg('vob'), out = await reg('voc'), anon = new Client();
  const webm = 'data:audio/webm;base64,' + Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(600, 5)]).toString('base64');
  const gid = (await a.post('/api/groups', { name: 'جروب صوت' })).json.id;
  const code = (await a.get(`/api/groups/${gid}`)).json.group.code;
  assert.equal((await b.post('/api/groups/join', { code })).status, 200);
  assert.equal((await a.post(`/api/groups/${gid}/messages`, { audio: 'data:audio/wav;base64,AAAA' })).status, 400);
  assert.equal((await a.post(`/api/groups/${gid}/messages`, { audio: 'data:audio/webm;base64,' + Buffer.alloc(50).toString('base64') })).status, 400);
  assert.equal((await a.post(`/api/groups/${gid}/messages`, { audio: 'data:audio/webm;base64,' + 'A'.repeat(2500001) })).status, 400);
  const sent = await a.post(`/api/groups/${gid}/messages`, { audio: webm, ms: 4200 });
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  assert.equal(sent.json.message.audio, true); assert.equal(sent.json.message.ms, 4200);
  const mid = sent.json.message.id;
  const list = JSON.stringify((await b.get(`/api/groups/${gid}/messages`)).json);
  assert.ok(!list.includes('base64'));
  assert.equal((await anon.get(`/api/groups/${gid}/messages/${mid}/audio`)).status, 401);
  assert.equal((await out.get(`/api/groups/${gid}/messages/${mid}/audio`)).status, 404);
  const got = await b.get(`/api/groups/${gid}/messages/${mid}/audio`);
  assert.equal(got.status, 200);
  assert.equal((await a.post(`/api/groups/${gid}/messages/${mid}/delete`)).status, 200);
  assert.equal((await b.get(`/api/groups/${gid}/messages/${mid}/audio`)).status, 404);
  // private
  assert.equal((await a.post('/api/friends/request', { username: 'vob' })).json.state, 'sent');
  assert.equal((await b.post('/api/friends/respond', { username: 'voa', accept: true })).json.state, 'friends');
  const dm = await a.post('/api/dm/vob', { audio: webm, ms: 3000 });
  assert.equal(dm.status, 200); assert.equal(dm.json.message.audio, true); assert.equal(dm.json.message.ms, 3000);
  assert.equal((await b.get(`/api/dm/photo/${dm.json.message.id}`)).status, 404);
  assert.equal((await b.get(`/api/dm/audio/${dm.json.message.id}`)).status, 200);
  assert.equal((await out.get(`/api/dm/audio/${dm.json.message.id}`)).status, 404);
  assert.equal((await anon.get(`/api/dm/audio/${dm.json.message.id}`)).status, 401);
});

test('editing and deleting your own messages in group and private chat', async () => {
  const a = await reg('eda'), b = await reg('edb'), out = await reg('edc');
  const jpeg = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200, 7)]).toString('base64');
  const gid = (await a.post('/api/groups', { name: 'جروب تعديل' })).json.id;
  const code = (await a.get(`/api/groups/${gid}`)).json.group.code;
  assert.equal((await b.post('/api/groups/join', { code })).status, 200);
  const m1 = (await a.post(`/api/groups/${gid}/messages`, { body: 'النسخة الأولى' })).json.message;
  assert.equal(m1.editedAt, 0);
  const ed = await a.post(`/api/groups/${gid}/messages/${m1.id}/edit`, { body: 'النسخة التانية' });
  assert.equal(ed.status, 200, JSON.stringify(ed.json));
  assert.equal(ed.json.message.body, 'النسخة التانية');
  assert.ok(ed.json.message.editedAt > 0);
  const list = (await b.get(`/api/groups/${gid}/messages`)).json.messages.find(m => m.id === m1.id);
  assert.equal(list.body, 'النسخة التانية'); assert.ok(list.editedAt > 0);
  assert.equal((await b.post(`/api/groups/${gid}/messages/${m1.id}/edit`, { body: 'مش بتاعي' })).status, 403);
  assert.equal((await a.post(`/api/groups/${gid}/messages/${m1.id}/edit`, { body: '   ' })).status, 400);
  const pic = (await a.post(`/api/groups/${gid}/messages`, { photo: jpeg })).json.message;
  assert.equal((await a.post(`/api/groups/${gid}/messages/${pic.id}/edit`, { body: 'كابشن' })).status, 400);
  assert.equal((await b.post(`/api/groups/${gid}/messages/${pic.id}/delete`)).status, 403);
  assert.equal((await a.post(`/api/groups/${gid}/messages/${pic.id}/delete`)).status, 200);
  assert.equal((await a.get(`/api/groups/${gid}/messages/${pic.id}/photo`)).status, 404);
  const webm = 'data:audio/webm;base64,' + Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(600, 5)]).toString('base64');
  const vo = (await a.post(`/api/groups/${gid}/messages`, { audio: webm, ms: 2000 })).json.message;
  assert.equal((await a.post(`/api/groups/${gid}/messages/${vo.id}/delete`)).status, 200);
  assert.equal((await a.get(`/api/groups/${gid}/messages/${vo.id}/audio`)).status, 404);
  const after = (await a.get(`/api/groups/${gid}/messages`)).json.messages;
  const dv = after.find(m => m.id === vo.id);
  assert.equal(dv.deleted, true); assert.equal(dv.audio, false); assert.equal(dv.body, '');
  assert.equal((await a.post('/api/friends/request', { username: 'edb' })).json.state, 'sent');
  assert.equal((await b.post('/api/friends/respond', { username: 'eda', accept: true })).json.state, 'friends');
  const d1 = (await a.post('/api/dm/edb', { body: 'مسودة' })).json.message;
  const de = await a.post(`/api/dm/edb/messages/${d1.id}/edit`, { body: 'نهائي' });
  assert.equal(de.status, 200, JSON.stringify(de.json));
  assert.equal(de.json.message.body, 'نهائي'); assert.ok(de.json.message.editedAt > 0);
  assert.equal((await b.post(`/api/dm/eda/messages/${d1.id}/edit`, { body: 'تغيير' })).status, 403);
  const th = (await b.get('/api/dm/eda')).json.messages.find(m => m.id === d1.id);
  assert.equal(th.body, 'نهائي'); assert.ok(th.editedAt > 0);
  const dp = (await a.post('/api/dm/edb', { photo: jpeg })).json.message;
  assert.equal((await b.post(`/api/dm/eda/messages/${dp.id}/delete`)).status, 403);
  assert.equal((await a.post(`/api/dm/edb/messages/${dp.id}/delete`)).status, 200);
  assert.equal((await b.get(`/api/dm/photo/${dp.id}`)).status, 404);
  const dv2 = (await b.get('/api/dm/eda')).json.messages.find(m => m.id === dp.id);
  assert.equal(dv2.deleted, true); assert.equal(dv2.photo, false);
  assert.equal((await out.post(`/api/dm/edb/messages/${dp.id}/delete`, {})).status, 403);
});
