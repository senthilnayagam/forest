import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { rollupOptions: { input: ['index.html', 'realism.html'] }, target: 'es2022', chunkSizeWarningLimit: 2000 },
});
