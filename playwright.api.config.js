import { defineConfig } from '@playwright/test'
import prototype from './playwright.config.js'

// A separate suite: no demo seed, route fulfillment or Node API simulator.
export default defineConfig({
  testDir: './tests-api',
  use: { baseURL: 'http://127.0.0.1:4180', trace: 'retain-on-failure' },
  // Split the faster desktop cases between the two shards, balancing their WebKit work.
  projects: ['phone', 'desktop-chromium', 'tablet'].map(name => prototype.projects.find(project => project.name === name)),
  outputDir: 'test-results-api',
})
