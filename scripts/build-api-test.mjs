import { apiInputs, recordApiBuild } from './api-build-receipt.mjs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const cli = join(dirname(require.resolve('vite/package.json')), 'bin/vite.js')
const root = join(import.meta.dirname, '..')
const source = apiInputs(root)
execFileSync(process.execPath, [cli, 'build', '--base=/', '--outDir=dist-api-test'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, VITE_PORTAL_MODE: 'api', VITE_API_BASE_URL: '' },
})
recordApiBuild(root, source)
