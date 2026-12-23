import { defineConfig, devices } from '@playwright/test'

// Set LIVE_URL to run the same checks against the published site.
const live = process.env.LIVE_URL
const channel = process.env.CI ? undefined : 'chrome'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { actionTimeout: 5_000, baseURL: live ?? 'http://localhost:4173/options-lab/', channel, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel, viewport: { width: 1280, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel, viewport: { width: 375, height: 812 } } },
  ],
  webServer: live
    ? undefined
    : { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173/options-lab/', reuseExistingServer: !process.env.CI },
})
