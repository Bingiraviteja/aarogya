// Runtime configuration from the environment. Mutable at runtime through /api/demo/config (sim speed, auto-doctor).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Local secrets (TURN, GCP) from .env when present; Cloud Run passes real env vars instead.
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* no .env */ }

export const config = {
  port: Number(process.env.PORT || 8080),
  dataDir: process.env.DATA_DIR || path.join(ROOT, 'data'), // 'memory' = nothing written to disk
  ai: (process.env.AI || 'on').toLowerCase() !== 'off',
  simSpeed: Math.max(0.01, Number(process.env.SIM_SPEED || 1)),
  // The stand-in doctor (rings by itself, signs by itself) is OFF unless asked for: every consultation in the app
  // is a real conversation with a person who joined as the doctor, and nothing is sent without a doctor signing.
  autoDoctor: (process.env.AUTO_DOCTOR || 'off').toLowerCase() === 'on',
  production: process.env.NODE_ENV === 'production',
  gcpProject: process.env.GCP_PROJECT || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
  geminiRegion: process.env.GEMINI_REGION || 'asia-south1',
  demoCode: '123456',
  // Who the doctor is is not checked in this demo: the doctor app opens on a list of doctors and anyone can join
  // as any of them (OPEN_DOCTORS). The reception desk step is dropped: "I have reached" tells the doctor, who
  // calls the patient in (DESK). Both follow AUTO_DOCTOR unless set, so the old tests keep the old flows.
  openDoctors: (process.env.OPEN_DOCTORS || ((process.env.AUTO_DOCTOR || 'off').toLowerCase() === 'on' ? 'off' : 'on')).toLowerCase() === 'on',
  desk: (process.env.DESK || ((process.env.AUTO_DOCTOR || 'off').toLowerCase() === 'on' ? 'on' : 'off')).toLowerCase() === 'on',
  webDist: path.join(ROOT, 'web', 'dist'),
};

export const inMemory = () => config.dataDir === 'memory';

/** Scale a simulated delay (ms at SIM_SPEED=1) by the current speed. */
export function simMs(ms) {
  return Math.max(15, Math.round(ms / config.simSpeed));
}
