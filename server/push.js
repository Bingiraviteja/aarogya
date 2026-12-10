// Web Push (VAPID). Keys are generated once and kept in the store (they survive /api/demo/reset).
import * as webpush from 'web-push';
import { db, save } from './store.js';

let configured = false;
let configuredKey = null;

export function ensureVapid() {
  if (!db.vapid) {
    db.vapid = webpush.generateVAPIDKeys();
    save();
  }
  if (!configured || configuredKey !== db.vapid.publicKey) {
    webpush.setVapidDetails('mailto:demo@aarogya.app', db.vapid.publicKey, db.vapid.privateKey);
    configuredKey = db.vapid.publicKey;
    configured = true;
  }
  return db.vapid.publicKey;
}

export function subscribe(userId, subscription) {
  if (!subscription?.endpoint) return false;
  db.pushSubs = db.pushSubs.filter((s) => s.subscription.endpoint !== subscription.endpoint);
  db.pushSubs.push({ userId, subscription, at: new Date().toISOString() });
  save();
  return true;
}

/** sendPush(userId, {title, body, url, tag, kind}) — best effort, never throws. */
export async function sendPush(userId, payload) {
  const subs = db.pushSubs.filter((s) => s.userId === userId);
  if (!subs.length) return 0;
  ensureVapid();
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify(payload), { TTL: 120 });
      sent += 1;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        db.pushSubs = db.pushSubs.filter((x) => x !== s);
        save();
      }
    }
  }));
  return sent;
}
