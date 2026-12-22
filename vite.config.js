import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { installNames } from './src/app/installNames.js'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Keep all platform settings and icons in the shared manifest.
function installManifests() {
  const defaults = JSON.parse(readFileSync(new URL('./public/manifest.webmanifest', import.meta.url), 'utf8'))
  const files = new Map(Object.entries(installNames).map(([role, name]) => {
    const id = './?install=' + role
    const manifest = { ...defaults, id, name, short_name: name, start_url: id + '#/dashboard' }
    return ['manifest-' + role + '.webmanifest', JSON.stringify(manifest)]
  }))
  // Preserve the installation identity and launch route across device variants.
  for (const [file, source] of [['manifest.webmanifest', JSON.stringify(defaults)], ...files]) {
    files.set(file.replace('.webmanifest', '-ipad.webmanifest'),
      JSON.stringify({ ...JSON.parse(source), orientation: 'landscape' }))
  }
  return {
    name: 'fitfinity-install-manifests',
    generateBundle() {
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source })
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url ?? ''
        const base = server.config.base
        const source = path.startsWith(base) && files.get(path.slice(base.length))
        if (!source) return next()
        res.setHeader('Content-Type', 'application/manifest+json')
        res.end(source)
      })
    },
  }
}

// Build one complete shell revision, including Vite's hashed bundles and public assets.
function staffPortalPwa() {
  let base
  let portalMode
  return {
    name: 'fitfinity-staff-pwa',
    apply: 'build',
    configResolved(config) {
      base = config.base
      portalMode = config.env.VITE_PORTAL_MODE ?? 'demo'
      if (!/^\/(?:[A-Za-z0-9_.-]+\/)*$/.test(base) || base.split('/').some(part => part === '.' || part === '..')) {
        throw new Error('Use an absolute directory path such as / or /FitfinityReact/ for the app base.')
      }
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        if (portalMode !== 'demo') return
        const adapter = Object.values(bundle).find(item => item.type === 'chunk' &&
          item.moduleIds.some(id => id.replaceAll('\\', '/').endsWith('/src/services/mockPortalAdapter.js')))
        if (!adapter) throw new Error('The demo portal startup adapter is missing from the build.')
        // Demo startup needs this module on every route. Fetch it with the shell,
        // while keeping its execution behind mode selection and API builds isolated.
        return [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: '', href: `${base}${adapter.fileName}` }, injectTo: 'head' }]
      },
    },
    writeBundle(options) {
      const directory = resolve(options.dir)
      const filesIn = (folder, prefix = '') => readdirSync(folder, { withFileTypes: true })
        .flatMap(entry => entry.isDirectory()
          ? filesIn(join(folder, entry.name), `${prefix}${entry.name}/`)
          : [`${prefix}${entry.name}`])
      const files = filesIn(directory).filter(file => file !== 'sw.js' && !file.endsWith('.map')).sort()
      const workerPath = join(directory, 'sw.js')
      const template = readFileSync(workerPath, 'utf8')
      const hash = createHash('sha256').update(base).update('\0').update(template)
      for (const file of files) hash.update(file).update('\0').update(readFileSync(join(directory, file)))
      const revision = hash.digest('hex').slice(0, 20)
      const resources = files.map(file => file === 'index.html' ? base : `${base}${file}`)
      if (!resources.includes(base) || !template.includes('__BASE_PATH__') || !template.includes('__BUILD_REVISION__') || !template.includes('/* __PRECACHE__ */ []')) {
        throw new Error('The complete Fitfinity PWA shell could not be generated.')
      }
      writeFileSync(workerPath, template
        .replace("'__BASE_PATH__'", JSON.stringify(base))
        .replace('__BUILD_REVISION__', revision)
        .replace('/* __PRECACHE__ */ []', JSON.stringify(resources)))
    },
  }
}

export default defineConfig({
  base: process.env.FITFINITY_BASE_PATH || '/',
  plugins: [react(), installManifests(), staffPortalPwa()],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    include: ['src/**/*.test.{js,jsx}'],
    exclude: ['tests/**', 'e2e/**', 'node_modules/**', 'dist/**'],
  },
})
