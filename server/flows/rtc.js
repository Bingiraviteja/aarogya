// ICE servers for the doctor–patient call.
//   GET /api/rtc/ice → { iceServers }
// STUN always; TURN (our coturn relay, TURN_HOST + TURN_SECRET) with short-lived credentials using the
// TURN REST scheme: username = "<expiry>:<userId>", credential = base64(HMAC-SHA1(secret, username)).
import crypto from 'node:crypto';

const STUN = { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
const TTL_SEC = 6 * 3600;

export function iceServersFor(userId) {
  const host = process.env.TURN_HOST;
  const secret = process.env.TURN_SECRET;
  if (!host || !secret) return [STUN];
  const username = `${Math.floor(Date.now() / 1000) + TTL_SEC}:${userId || 'anon'}`;
  const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
  return [
    STUN,
    { urls: [`turn:${host}:3478?transport=udp`, `turn:${host}:3478?transport=tcp`], username, credential },
  ];
}

export default function rtcFlow(r, ctx) {
  r.get('/rtc/ice', ctx.auth(['patient', 'doctor']), (req, res) => {
    res.json({ iceServers: iceServersFor(req.userId), turn: !!(process.env.TURN_HOST && process.env.TURN_SECRET) });
  });
}
