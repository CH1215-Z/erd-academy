import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  webServer: { command: 'npm run dev -- --host 127.0.0.1 --port 5190 --strictPort', port: 5190 },
  use: {
    baseURL: 'http://127.0.0.1:5190',
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
});
