import { defineConfig } from '@playwright/test'
import api from './playwright.api.config.js'
import prototype from './playwright.config.js'

// One uninterrupted journey per device against a fresh, isolated PostgreSQL worker.
export default defineConfig({
  ...api,
  // Exercise Chromium's own device selection and getUserMedia paths
  // with virtual hardware. Never request the host's physical camera.
  projects: prototype.projects.map(project => project.name === 'desktop-chromium'
    ? { ...project, use: { ...project.use,
      launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } } }
    : project),
  testMatch: 'master.walkthrough.js',
  forbidOnly: true,
  workers: 1,
  retries: 0,
  outputDir: 'test-results-api/master',
  // Covers two separate staff sign-ins, two purchases, PDF processing, video and signatures.
  timeout: 120000,
})
