import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// API_PORT: the Node server this dev server proxies to (default 8080). Playwright sets it per agent.
const apiPort = Number(process.env.API_PORT || 8080);
const target = `http://localhost:${apiPort}`;

export default defineConfig({
  root: 'web',
  publicDir: 'public',
  build: { outDir: 'dist', emptyOutDir: true },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      devOptions: { enabled: process.env.PWA_DEV === '1', type: 'module' },
      // public/assets, public/icons and push-sw.js are already precached by workbox.globPatterns. Listing them here
      // too made Workbox see assets/dr-suresh-rao.jpg twice with different revisions and abort the whole precache
      // (add-to-cache-list-conflicting-entries): no offline shell.
      includeAssets: [],
      manifest: {
        name: 'Aarogya',
        short_name: 'Aarogya',
        description: 'Talk to Aarogya in your language, see the right doctor, get your medicines.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#FFFFFF',
        theme_color: '#0B9E3A',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Doctor app', url: '/doctor', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/ws/, /^\/voice/, /^\/interpret/],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024, // the mic noise cleaner is 1.9 MB
        importScripts: ['/push-sw.js'],
        globPatterns: ['**/*.{js,css,html,png,jpg,svg,woff2}'],
        // Only Vite's hashed build files skip the revision check (public/assets/dr-suresh-rao.jpg is not hashed).
        dontCacheBustURLsMatching: /-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/,
        runtimeCaching: [
          { urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\//, handler: 'StaleWhileRevalidate', options: { cacheName: 'fonts' } },
        ],
      },
    }),
  ],
  server: {
    port: Number(process.env.WEB_PORT || 5173),
    strictPort: true,
    host: true,
    proxy: {
      '/api': { target, changeOrigin: true },
      '/ws': { target: target.replace('http', 'ws'), ws: true },
      '/voice': { target: target.replace('http', 'ws'), ws: true },
      '/interpret': { target: target.replace('http', 'ws'), ws: true },
    },
  },
  preview: { port: Number(process.env.WEB_PORT || 4173) },
});
