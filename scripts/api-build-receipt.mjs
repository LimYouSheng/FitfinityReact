import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const receipt = 'work/api-build-receipt.json'
const inputs = ['src', 'public', 'index.html', 'vite.config.js', 'package.json', 'package-lock.json',
  'backend/app/opening-hours.json', 'scripts/build-api-test.mjs', 'scripts/api-build-receipt.mjs']
const rebuild = 'Run npm run build:api-test before starting the API browser suite.'

// Frame paths and content independently so file boundaries and renames affect the digest.
function fingerprint(root, names) {
  const hash = createHash('sha256')
  function visit(name) {
    const file = join(root, name)
    const stat = lstatSync(file)
    if (stat.isDirectory()) {
      for (const child of readdirSync(file).sort()) visit(join(name, child))
    } else {
      if (!stat.isFile()) throw new Error(`Unexpected build input: ${name}`)
      hash.update(JSON.stringify([name, stat.size])).update(readFileSync(file))
    }
  }
  names.forEach(visit)
  return hash.digest('hex')
}

export function apiInputs(root) {
  const env = ['.env', '.env.local', '.env.production', '.env.production.local']
  return fingerprint(root, [...inputs, ...env.filter(name => existsSync(join(root, name)))])
}

function output(root) {
  if (!existsSync(join(root, 'dist-api-test/index.html'))) throw new Error(rebuild)
  return fingerprint(root, ['dist-api-test'])
}

export function recordApiBuild(root, source) {
  if (source !== apiInputs(root)) throw new Error(`Source changed during compilation. ${rebuild}`)
  mkdirSync(join(root, 'work'), { recursive: true })
  writeFileSync(join(root, receipt), JSON.stringify({ source, bundle: output(root) }))
}

export function checkApiBuild(root) {
  const path = join(root, receipt)
  if (!existsSync(path)) throw new Error(`Missing API build receipt. ${rebuild}`)
  const { source, bundle } = JSON.parse(readFileSync(path, 'utf8'))
  if (source !== apiInputs(root) || bundle !== output(root)) throw new Error(`Stale API build. ${rebuild}`)
}
