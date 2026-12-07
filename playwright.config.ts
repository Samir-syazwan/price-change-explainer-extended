// End-to-end test in a real browser (npm run build first). Locally it uses the installed Microsoft Edge; in CI,
// Playwright's Chromium (npx playwright install chromium).
import { defineConfig } from '@playwright/test'

const PORT = 3377
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  reporter: process.env.CI ? 'line' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env.CI ? undefined : 'msedge',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node tests/e2e/start-server.ts',
    url: `http://127.0.0.1:${PORT}/api/health`,
    env: { PORT: String(PORT), HOST: '127.0.0.1' },
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
