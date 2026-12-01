import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

export default ({ mode }) => ({
  plugins: [{
    name: 'landing-walkthrough',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'media/peel-demo.mp4', source: readFileSync(resolve(import.meta.dirname, '../demo/peel-demo.mp4')) });
    },
  }],
  server: { proxy: { '/api': 'http://127.0.0.1:8080' } },
  build: {
    outDir: mode === 'landing' ? '.artifacts/landing' : 'dist',
    rollupOptions: { input: mode === 'landing' ? { home: resolve(import.meta.dirname, 'index.html') } : { home: resolve(import.meta.dirname, 'index.html'), app: resolve(import.meta.dirname, 'app.html') } },
    chunkSizeWarningLimit: 900,
  },
});
