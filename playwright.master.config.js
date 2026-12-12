import { defineConfig } from '@playwright/test'
import api from './playwright.api.config.js'

// One uninterrupted journey per device against a fresh, isolated PostgreSQL worker.
export default defineConfig({
  ...api,
  testMatch: 'master.walkthrough.js',
  forbidOnly: true,
  workers: 1,
  retries: 0,
  outputDir: 'test-results-api/master',
  // Covers two separate staff sign-ins, two purchases, PDF processing, video and signatures.
  timeout: 120000,
})
