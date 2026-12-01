import { resolve } from 'node:path';

export default {
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
  build: { rollupOptions: { input: { home: resolve(import.meta.dirname, 'index.html'), app: resolve(import.meta.dirname, 'app.html') } }, chunkSizeWarningLimit: 900 },
};
