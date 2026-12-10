// PORT = API port for this run (each parallel agent uses its own). Web (Vite dev) runs on PORT+1000.
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT || 4100);
const WEB = PORT + 1000;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: `test-results/${PORT}`,
  use: {
    baseURL: `http://localhost:${WEB}`,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    geolocation: { latitude: 17.4483, longitude: 78.3915 },
    permissions: ['geolocation', 'microphone', 'camera', 'notifications'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: [
    {
      command: `node server/index.js`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      env: { PORT: String(PORT), DATA_DIR: 'memory', AI: 'off', SIM_SPEED: process.env.SIM_SPEED || '50', AUTO_DOCTOR: process.env.AUTO_DOCTOR || 'on' },
      timeout: 30_000,
    },
    {
      command: `npx vite --port ${WEB} --strictPort`,
      url: `http://localhost:${WEB}/`,
      reuseExistingServer: false,
      env: { API_PORT: String(PORT), WEB_PORT: String(WEB) },
      timeout: 60_000,
    },
  ],
});
