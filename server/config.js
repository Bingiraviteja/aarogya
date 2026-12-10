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
  autoDoctor: (process.env.AUTO_DOCTOR || 'on').toLowerCase() !== 'off',
  production: process.env.NODE_ENV === 'production',
  gcpProject: process.env.GCP_PROJECT || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
  geminiRegion: process.env.GEMINI_REGION || 'asia-south1',
  demoCode: '123456',
  webDist: path.join(ROOT, 'web', 'dist'),
};

export const inMemory = () => config.dataDir === 'memory';

/** Scale a simulated delay (ms at SIM_SPEED=1) by the current speed. */
export function simMs(ms) {
  return Math.max(15, Math.round(ms / config.simSpeed));
}
