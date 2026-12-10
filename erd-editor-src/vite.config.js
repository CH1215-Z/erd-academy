import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const pages = {
  main: 'index.html',
  library: 'library/index.html',
  login: 'login/index.html',
  signup: 'signUp/free/index.html',
  editor: 'd/index.html',
  community: 'd/PK2Ae7d4asTRqHpHx/index.html',
  shop: 'd/A2soSyPB2aE2CwXWR/index.html',
};

export default defineConfig({
  base: '/',
  build: {
    outDir: 'dist',
    rollupOptions: { input: Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, resolve(__dirname, v)])) },
  },
});
