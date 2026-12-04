import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: 'production.spec.ts',
  timeout: 90_000,
  use: { baseURL: 'http://127.0.0.1:4178/ipfx/' },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4178 --strictPort --base /ipfx/',
    url: 'http://127.0.0.1:4178/ipfx/',
  },
})
