// Web server: serves web/ and bridges one browser WebSocket to one VoiceSession.
// Browser -> server: binary = PCM16 mono 16 kHz from the mic; JSON {type:"end"} to hang up.
// Server -> browser: binary = PCM16 mono 24 kHz to play; JSON events (ready, caption, interrupted,
// turn_complete, report, booking, emergency, ended, error).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { VoiceSession } from './session.js';
import { listUsers } from './users.js';
import { clinical } from './clinical.js';

const PORT = Number(process.env.PORT || 8090);
const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/users') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(listUsers()));
  }
  const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(WEB, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', async (sock, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const userId = q.get('user') || 'ramesh';
  const send = (o) => { if (sock.readyState === 1) sock.send(JSON.stringify(o)); };
  let s;
  try { s = new VoiceSession(userId, { source: 'browser', languageSwitch: q.get('switch') !== '0' }); }
  catch (e) { send({ type: 'error', message: `Unknown user ${userId}` }); return sock.close(); }

  s.on('audio', (b) => { if (sock.readyState === 1) sock.send(b, { binary: true }); });
  for (const k of ['caption', 'report', 'booking', 'emergency', 'error'])
    s.on(k, (d) => send({ type: k, ...d }));
  s.on('interrupted', () => send({ type: 'interrupted' }));
  s.on('turn_complete', () => send({ type: 'turn_complete' }));
  s.on('ended', (d) => { send({ type: 'ended', ...d, latency: s.log.latency, cost: s.log.cost }); setTimeout(() => sock.close(), 200); });

  const pending = [];
  sock.on('message', (data, isBinary) => {
    if (isBinary) { if (s.ws) s.sendAudio(Buffer.from(data)); else pending.push(Buffer.from(data)); return; }
    let m; try { m = JSON.parse(data.toString()); } catch { return; }
    if (m.type === 'end') s.close('user_ended');
    if (m.type === 'text' && m.text) s.sendText(m.text);
  });
  sock.on('close', () => s.close('browser_closed'));

  try {
    await s.start();
    send({ type: 'ready', session_id: s.id, user: s.user.name, language_code: s.log.language_code });
    pending.length = 0; // audio captured before the agent spoke is dropped; the agent greets first
  } catch (e) {
    send({ type: 'error', message: e.message });
    sock.close();
  }
});

server.listen(PORT, () => {
  console.log(`Aarogya voice agent on http://localhost:${PORT}`);
  console.log(`Clinical KB: ${Object.keys(clinical.complaints).length} complaint guides, ${Object.keys(clinical.tests).length} test guides, glossary ${clinical.glossary ? 'yes' : 'no'}`);
  if (clinical.problems.length) console.log('KB problems:\n ' + clinical.problems.join('\n '));
});
