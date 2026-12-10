import { defineConfig } from 'vite';
import { resolve } from 'node:path';
// the class site: academy.html becomes index.html of a static site (GitHub Pages or a NAS)
export default defineConfig({
  base: './',
  publicDir: 'public-academy',
  build: {
    outDir: 'dist-academy', emptyOutDir: true, assetsInlineLimit: 0,
    rollupOptions: { input: { index: resolve(__dirname, 'academy.html') } },
  },
});
