// Aarogya server: express API + static web/dist + /ws websocket. Loads server/flows/*.js.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { config, ROOT } from './config.js';
import { load, getSession, saveNow } from './store.js';
import { attachWebSocket, setTokenResolver, closeAll } from './events.js';
import { buildApi, ctx } from './api.js';
import { ensureVapid } from './push.js';
import { startReminderTicker, resume as resumeSim } from './sim.js';
import * as store from './store.js';
import { attachVoice, voiceAvailable } from './voice-live.js';
import { restore, flush } from './backup.js';
import { attachInterpreter } from './voice-interpret.js';
import { closeVisit } from './voice-clinic.js';
import { ensureDemoPatient } from './demo-patient.js';

export async function createServer() {
  if (config.dataDir !== 'memory') await restore(config.dataDir);
  load();
  ensureVapid();
  setTokenResolver((t) => getSession(t));

  const app = express();
  app.disable('x-powered-by');
  const api = buildApi();

  // Flow-specific routes: server/flows/<flow>.js → export default (router, ctx) => void
  const flowsDir = path.join(ROOT, 'server', 'flows');
  if (fs.existsSync(flowsDir)) {
    for (const f of fs.readdirSync(flowsDir).filter((x) => x.endsWith('.js')).sort()) {
      try {
        const mod = await import(pathToFileURL(path.join(flowsDir, f)).href);
        if (typeof mod.default === 'function') mod.default(api, ctx);
      } catch (e) {
        console.error(`[flows] could not load ${f}:`, e);
      }
    }
  }

  app.get('/api/voice/status', (req, res) => res.json({ live: voiceAvailable() }));
  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ error: `no route ${req.method} ${req.originalUrl}` }));
  // eslint-disable-next-line no-unused-vars
  app.use('/api', (err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error('[api]', req.method, req.originalUrl, err);
    res.status(status).json({ error: err.message || 'Something went wrong' });
  });

  if (fs.existsSync(config.webDist)) {
    app.use(express.static(config.webDist, {
      index: false,
      setHeaders(res, p) {
        if (/sw\.js$|workbox-.*\.js$|push-sw\.js$/.test(p)) res.setHeader('Cache-Control', 'no-cache');
        else if (/\/assets\/.*-[A-Za-z0-9_-]{8}\./.test(p)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }));
    app.get('*', (req, res) => {
      // A file that is not there (an old code chunk after a new build) must say so, not answer with the app page.
      if (req.path.startsWith('/assets/') || /\.[a-z0-9]{2,5}$/i.test(req.path)) return res.status(404).type('text').send('not found');
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(config.webDist, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => res.type('text').send('Aarogya API is running. Build the web app (npm run build) or use the Vite dev server.'));
  }

  const server = http.createServer(app);
  attachWebSocket(server);
  attachVoice(server, { resolveToken: getSession, store });
  attachInterpreter(server, { resolveToken: getSession });
  startReminderTicker();
  resumeSim();
  // Visits already signed or cancelled are not coming any more in memory (an older build never told it).
  for (const c of store.db.consults) if (c.type === 'visit' && ['sent', 'cancelled'].includes(c.status) && !c.fixture) closeVisit(c, c.status === 'sent' ? 'the visit happened' : 'cancelled').catch(() => {});
  ensureDemoPatient().catch((e) => console.error('[demo patient]', e.message)); // Vibha, 9000000009 (server/demo-patient.js)
  return server;
}

export async function start(port = config.port) {
  const server = await createServer();
  await new Promise((resolve) => server.listen(port, resolve));
  console.log(`[aarogya] http://localhost:${port}  data=${config.dataDir} ai=${config.ai ? 'on' : 'off'} simSpeed=${config.simSpeed}`);
  const stop = async () => {
    try { saveNow(); } catch { /* ignore */ }
    closeAll();
    setTimeout(() => process.exit(0), 8000).unref(); // Cloud Run allows 10 s after SIGTERM
    await flush(config.dataDir).catch(() => {});
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return server;
}

function realUrl(p) {
  try { return pathToFileURL(fs.realpathSync(p)).href.toLowerCase(); } catch { return ''; }
}
const isMain = !!process.argv[1] && realUrl(process.argv[1]) === realUrl(new URL(import.meta.url).pathname);
if (isMain) start();
