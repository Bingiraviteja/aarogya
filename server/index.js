// Aarogya server: serves the built frontend (web/dist) and the /api routes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

// Minimal .env loader (repo root), so `node server/index.js` works without extra tooling.
// Real environment variables win; a missing .env is fine.
try {
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {
  /* no .env: run without keys */
}

const { loadStore } = await import('./store.js');
const { hasKey } = await import('./sarvam.js');
const { llmName, hasLLM } = await import('./providers/llm.js');
const { ttsName } = await import('./providers/tts.js');
const { default: speech } = await import('./routes/speech.js');
const { default: conversation, warmProviders: conversationWarm } = await import('./routes/conversation.js');
const { default: doctor } = await import('./routes/doctor.js');
const { default: checkin } = await import('./routes/checkin.js');
const { default: patient } = await import('./routes/patient.js');

loadStore();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// CORS for /api so a Vite dev server on another port can call us directly (a proxy also works).
app.use('/api', (req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// voiceAI: the spoken conversation works (a model plus speech). `providers` names which service runs each stage
// (null = not configured); it is for operators and never shown to patients.
app.get('/api/health', (req, res) =>
  res.json({ ok: true, voiceAI: hasLLM() && hasKey(), providers: { stt: hasKey() ? 'sarvam' : null, llm: llmName(), tts: ttsName() } })
);
app.use('/api', speech);
app.use('/api', conversation);
app.post('/api/warm', (req, res) => {
  conversationWarm();
  res.json({ ok: true });
});
app.use('/api', doctor);
app.use('/api', checkin);
app.use('/api', patient);
app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

// Frontend: web/dist with SPA fallback, or a placeholder while the frontend is not built.
const dist = path.join(root, 'web', 'dist');
const indexHtml = path.join(dist, 'index.html');
app.use(express.static(dist, { index: false, maxAge: '1h' }));
app.get('*', (req, res) => {
  if (fs.existsSync(indexHtml)) return res.sendFile(indexHtml);
  res
    .type('html')
    .send(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Aarogya</title>` +
        `<body style="font-family:system-ui;max-width:36rem;margin:4rem auto;padding:0 1rem;line-height:1.5">` +
        `<h1>Aarogya</h1><p>The API is running. The web app has not been built yet (<code>web/dist</code> is missing).</p>` +
        `<p>Voice AI key: <b>${hasKey() ? 'set' : 'not set'}</b>. Try <a href="/api/health">/api/health</a> or <a href="/api/queue">/api/queue</a>.</p></body>`
    );
});

// JSON errors (never echo internals).
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'audio_too_large' });
  if (err?.name === 'MulterError') return res.status(400).json({ error: 'bad_upload' });
  console.error('[error]', err?.message || err);
  res.status(500).json({ error: 'server_error' });
});

// Prepare the model's output schemas (names match the calls, so the provider's cache is reused).
{
  const { warmSchemas } = await import('./providers/llm.js');
  const { TURN_SCHEMA } = await import('./prompts/conversation.js');
  const { WRITE_SCHEMA, CHECK_SCHEMA, CHIP_CHECK_SCHEMA } = await import('./prompts/writeup.js');
  const { CHECKIN_SCHEMA } = await import('./prompts/checkin.js');
  warmSchemas({ intake_turn: TURN_SCHEMA, visit_writeup: WRITE_SCHEMA, visit_check: CHECK_SCHEMA, chip_check: CHIP_CHECK_SCHEMA, checkin_turn: CHECKIN_SCHEMA });
}

const port = Number(process.env.PORT) || 3000;
const { attachVoice } = await import('./routes/voice.js');
const server = app.listen(port, () => {
  console.log(`Aarogya listening on http://localhost:${port} (voice AI ${hasKey() ? 'enabled' : 'disabled: SARVAM_API_KEY not set'})`);
});
attachVoice(server);
