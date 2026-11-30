import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, /api is proxied to the backend (default http://localhost:3000; override with VITE_API_TARGET).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: { '/api': { target: env.VITE_API_TARGET || 'http://localhost:3000', changeOrigin: true, ws: true } },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      // The in-browser mock (VITE_MOCK=1) has no side effects of its own: drop it from normal builds.
      rollupOptions: { treeshake: { moduleSideEffects: (id) => !id.endsWith('/src/api/mock.js') } },
    },
  };
});
