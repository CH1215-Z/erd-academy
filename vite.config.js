import { defineConfig } from 'vite';
// builds the static site into docs/, which GitHub Pages serves (the same files work on a NAS web server)
export default defineConfig({
  base: './',
  publicDir: 'public-academy',
  build: { outDir: 'docs', emptyOutDir: true, assetsInlineLimit: 0 },
});
