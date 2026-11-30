import { defineConfig, devices } from '@playwright/test'

// Full-stack E2E: the app runs against a local Supabase (supabase start), so sign-up, RLS,
// Storage and the database are real. Run with: npm run test:e2e:supabase
// Needs SUPABASE_URL (default http://127.0.0.1:54321), SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY
// (from `supabase status -o env`). The service key is used only by the test to check the database.
const port = 5198
const url = process.env.SUPABASE_URL || 'http://127.0.0.1:54321'
const anon = process.env.SUPABASE_ANON_KEY || ''
if (!anon || !process.env.SUPABASE_SERVICE_ROLE_KEY)
  throw new Error('Set SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (supabase status -o env)')

export default defineConfig({
  testDir: 'e2e/backend',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'on-first-retry',
  },
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    env: {
      ...process.env,
      VITE_SUPABASE_URL: url,
      VITE_SUPABASE_ANON_KEY: anon,
      VITE_INSTAGRAM_APP_ID: '',
    },
  },
})
