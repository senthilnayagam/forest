import { cpSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  plugins: [{
    name: 'reference-gallery',
    writeBundle({ dir }) {
      cpSync('reference-outlines', resolve(dir, 'reference-outlines'), { recursive: true });
    },
  }],
  worker: { format: 'es' },
  build: { rollupOptions: { input: ['index.html', 'realism.html'] }, target: 'es2022', chunkSizeWarningLimit: 2000 },
});
