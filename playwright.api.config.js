import { defineConfig } from '@playwright/test'
import prototype from './playwright.config.js'

// A separate suite: no demo seed, route fulfillment or Node API simulator.
export default defineConfig({
  testDir: './tests-api',
  use: { baseURL: 'http://127.0.0.1:4180', trace: 'retain-on-failure' },
  // Two high-resolution WebKit workers compete with continuous trace capture.
  // Preserve action snapshots and take a still at failure on the tablet.
  projects: prototype.projects.map(project => project.name === 'tablet'
    ? { ...project, use: { ...project.use,
      trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true, sources: true },
      screenshot: 'only-on-failure' } }
    : project),
  outputDir: 'test-results-api',
})
