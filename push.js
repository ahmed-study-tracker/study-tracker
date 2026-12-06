// Web push: the app sends a notification to every device a user allowed.
// iOS only delivers these when the app is added to the home screen (16.4+),
// which is why the manifest is a standalone PWA and the worker lives at /sw.js.
import * as webpush from 'web-push';

// Every attempt is kept in memory so tests (and the logs) can see what was sent.
export const pushSent = [];

export function createPush({ query, env = process.env }) {
  const publicKey = String(env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(env.VAPID_SUBJECT || 'mailto:admin@example.com').trim();
  const dry = env.PUSH_DRY === '1';
  const ready = !!(publicKey && privateKey);
  if (ready && !dry) webpush.setVapidDetails(subject, publicKey, privateKey);

  async function send(userIds, payload) {
    const ids = [...new Set((userIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0))];
    if (!ids.length) return 0;
    if (!ready) { pushSent.push({ skipped: 'no-keys', ids, payload }); return 0; }
    const holes = ids.map((_, i) => `$${i + 1}`).join(',');
    const rows = await query(`SELECT s.id, s.endpoint, s.p256dh, s.auth FROM push_subs s JOIN users u ON u.id = s.user_id WHERE s.user_id IN (${holes}) AND u.push_enabled = TRUE AND u.blocked_at IS NULL`, ids);
    pushSent.push({ ids, payload, subs: rows.length });
    if (pushSent.length > 200) pushSent.shift();
    if (dry) return rows.length;
    let ok = 0;
    await Promise.all(rows.map(async r => {
      try {
        await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, JSON.stringify(payload), { TTL: 3600 });
        ok++;
      } catch (e) {
        const code = e && e.statusCode;
        if (code === 404 || code === 410) await query('DELETE FROM push_subs WHERE id = $1', [r.id]).catch(() => {});
      }
    }));
    return ok;
  }

  return { ready, publicKey, send };
}
