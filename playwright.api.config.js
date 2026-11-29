import { defineConfig } from '@playwright/test'
import prototype from './playwright.config.js'

// A separate suite: no demo seed, route fulfillment or Node API simulator.
export default defineConfig({
  testDir: './tests-api',
  use: { baseURL: 'http://127.0.0.1:4180', trace: 'retain-on-failure' },
  // Measured phone cases are slower than tablet: split phone between the two shards,
  // retaining every project/case with two workers and the existing job budget.
  projects: ['desktop-chromium', 'phone', 'tablet'].map(name => prototype.projects.find(project => project.name === name)),
  outputDir: 'test-results-api',
})
