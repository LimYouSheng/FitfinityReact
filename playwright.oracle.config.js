import { defineConfig } from '@playwright/test'
import visual from './playwright.visual.config.js'

const theme = process.env.FITFINITY_ORACLE_THEME
if (!['dark', 'light'].includes(theme)) throw new Error('Select the dark or light Oracle')

const sizes = { desktop: [1440, 900], ipad: [1024, 768], phone: [390, 844] }
export default defineConfig({
  ...visual,
  testIgnore: [],
  testDir: './tests/visual/oracle',
  outputDir: './work/oracle-results/' + theme,
  snapshotPathTemplate: '{testDir}/../snapshots/{projectName}/oracle/{arg}{ext}',
  projects: visual.projects.map(project => {
    const [width, height] = sizes[project.name]
    return { ...project, use: { ...project.use, viewport: { width, height }, colorScheme: theme } }
  }),
})
