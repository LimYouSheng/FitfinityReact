import { defineConfig, devices } from '@playwright/test'

// A single Linux container renderer owns these pixels; Safari behavior remains in the normal suite.
export default defineConfig({
  testDir: './tests/visual',
  testIgnore: '**/oracle/**',
  outputDir: './work/visual-results',
  snapshotPathTemplate: '{testDir}/snapshots/{projectName}/{arg}{ext}',
  updateSnapshots: 'none',
  forbidOnly: true,
  retries: 0,
  workers: 1,
  // User-approved colour-only tolerance for measured 1–2 RGB-level edge rounding.
  // No differing pixels beyond that threshold, masks, retries or baseline updates.
  expect: { toHaveScreenshot: { maxDiffPixels: 0, threshold: 0.01, animations: 'disabled', caret: 'hide', scale: 'css' } },
  use: { baseURL: 'http://127.0.0.1:4175', browserName: 'chromium', locale: 'en-SG', timezoneId: 'Asia/Singapore', colorScheme: 'dark', reducedMotion: 'reduce', deviceScaleFactor: 1, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'ipad', use: { viewport: { width: 1180, height: 820 }, hasTouch: true, userAgent: devices['iPad (gen 7) landscape'].userAgent } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
  webServer: { command: 'npx vite --config tests/visual/vite.config.js --host 127.0.0.1 --port 4175', port: 4175, reuseExistingServer: false },
})
