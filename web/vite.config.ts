import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // In development the app runs on 5173 and the server on 3000. This keeps
    // the browser on one origin, so there is no mixed content and no CORS.
    proxy: {
      '/ws': { target: 'http://127.0.0.1:3000', ws: true },
      '/healthz': { target: 'http://127.0.0.1:3000' },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
