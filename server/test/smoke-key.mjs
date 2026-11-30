// With-key smoke test: starts the server on port 3102 (reads .env), exercises every model/speech path once.
// Run: node server/test/smoke-key.mjs     (needs SARVAM_API_KEY and a language model in .env; makes real calls)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 3102;
const base = `http://localhost:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aarogya-smoke-'));
let pass = 0;
let fail = 0;
const ok = (cond, name, extra = '') => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? `  (${extra})` : ''}`);
};
const post = (p, body, token) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body || {}) });

const server = spawn(process.execPath, [path.join(root, 'server', 'index.js')], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));
const stop = () => server.kill();
process.on('exit', stop);

async function ndjson(res) {
  const out = [];
  let buf = '';
  for await (const c of res.body) {
    buf += Buffer.from(c).toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      out.push(JSON.parse(buf.slice(0, i)));
      buf = buf.slice(i + 1);
    }
  }
  return out;
}

try {
  for (let i = 0; i < 50 && !/listening/.test(log); i++) await new Promise((r) => setTimeout(r, 200));
  const health = await (await fetch(`${base}/api/health`)).json();
  ok(health.voiceAI === true && health.providers.llm && health.providers.stt && health.providers.tts, 'health reports providers', JSON.stringify(health.providers));

  // JSON turn with debug timings
  const { sessionId } = await (await post('/api/session')).json();
  const t1 = await (await post('/api/turn?debug=1', { sessionId, text: 'मुझे तीन दिन से पेट में दर्द हो रहा है', language: 'hi-IN', confidence: 1 })).json();
  ok(t1.stage === 'asking' && /[ऀ-ॿ]/.test(t1.reply) && t1.facts.length > 0, '/api/turn Hindi first turn', t1.reply);
  ok(t1.timings && Array.isArray(t1.timings.llm), '/api/turn?debug=1 returns timings');

  // streamed turn: sentence, audio, turn, end
  const ev = await ndjson(await post('/api/turn/stream?debug=1', { sessionId, text: 'पेट के ऊपर वाले हिस्से में जलन है', language: 'hi-IN', confidence: 1 }));
  const types = ev.map((e) => e.type);
  ok(types.includes('sentence') && types.includes('audio') && types.includes('turn') && types.at(-1) === 'end', '/api/turn/stream events', [...new Set(types)].join(','));
  const turn = ev.find((e) => e.type === 'turn');
  ok(turn && ev.filter((e) => e.type === 'sentence').map((e) => e.text).join(' ') === turn.reply, 'streamed sentences equal the final reply');

  // speech
  const tts = await (await post('/api/tts', { text: 'मेरा नाम सुनील है।', language: 'hi-IN' })).json();
  ok(tts.audio && tts.mime === 'audio/mpeg', '/api/tts');
  const ttsStream = await post('/api/tts/stream', { text: 'Hello there.', language: 'en-IN' });
  const bytes = Buffer.from(await ttsStream.arrayBuffer()).length;
  ok(ttsStream.status === 200 && bytes > 1000, '/api/tts/stream', `${bytes} bytes`);
  const fd = new FormData();
  fd.append('audio', new Blob([Buffer.from(tts.audio, 'base64')], { type: 'audio/mpeg' }), 'a.mp3');
  const stt = await (await fetch(`${base}/api/stt`, { method: 'POST', body: fd })).json();
  ok(stt.language === 'hi-IN' && /सुनील|Sunil/.test(stt.text), '/api/stt round trip', stt.text);

  // voice WebSocket, typed message
  const { sessionId: vs } = await (await post('/api/session')).json();
  const wsEv = await new Promise((resolve) => {
    const got = [];
    const ws = new WebSocket(`ws://localhost:${PORT}/api/voice?sessionId=${vs}`);
    ws.on('message', (d) => {
      const o = JSON.parse(String(d));
      got.push(o.type);
      if (o.type === 'ready') ws.send(JSON.stringify({ type: 'text', text: 'I have had a sore throat for four days', language: 'en-IN' }));
      if (o.type === 'end' || o.type === 'error') {
        ws.close();
        resolve(got);
      }
    });
    setTimeout(() => resolve(got), 30000);
  });
  ok(wsEv.includes('ready') && wsEv.includes('sentence') && wsEv.includes('audio') && wsEv.includes('turn'), '/api/voice WebSocket turn', [...new Set(wsEv)].join(','));

  // signed-in patient: name and number are not asked
  const { demoCode } = await (await post('/api/patient/otp', { phone: '9000000102' })).json();
  const { token } = await (await post('/api/patient/login', { phone: '9000000102', code: demoCode })).json();
  const known = await (await post('/api/session', {}, token)).json();
  ok(known.knownPatient === true, 'session knows the signed-in patient');
  const kt = await (await post('/api/turn', { sessionId: known.sessionId, text: 'मुझे दो दिन से बुखार है', language: 'hi-IN', confidence: 1 }, token)).json();
  ok(kt.facts.some((f) => f.kind === 'phone') && !/नाम|नंबर|number/i.test(kt.reply), 'known patient: no name/number question', kt.reply);

  // check-in answered from /me; a side effect must never come back as "taken"
  const me = await (await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}` } })).json();
  const rxId = me.medicines[0]?.prescriptionId;
  const ci = await (await post('/api/me/checkin/answer', { prescriptionId: rxId }, token)).json();
  ok(ci.sessionId && ci.reply, '/api/me/checkin/answer starts the call', ci.reply);
  const ct = await (await post('/api/checkin/turn', { sessionId: ci.sessionId, text: 'हाँ रोज़ ले रही हूँ, पर गोली के बाद जी मिचलाता है', language: 'hi-IN', confidence: 1 }, token)).json();
  ok(ct.status === 'side_effect' || ct.status === 'worse', 'check-in with a side effect is not "taken"', `status=${ct.status} alerts=${JSON.stringify(ct.alerts)}`);
} catch (err) {
  fail++;
  console.log('FAIL exception', err.stack);
} finally {
  stop();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log(log.split('\n').filter((l) => /error|fail|warn/i.test(l)).slice(-15).join('\n'));
  process.exit(fail ? 1 : 0);
}
