// Update only the generated portions of the reference. Keep permissions and evidence human-reviewed.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { PORTAL_CONTRACTS } from '../src/services/portalContracts.js'

const read = path => readFileSync(path, 'utf8')
const source = read('backend/contracts/openapi.json')
const { paths, components } = JSON.parse(source)
const files = new Map()
const directory = 'docs/api-contract/'
const index = directory + 'index.md'
const groups = ['identity-and-staff', 'clients-and-packages', 'sessions-and-media', 'reporting-and-operations']
const link = (text, line, prefix = '../../') => '[' + text + '](' + prefix + 'backend/contracts/openapi.json#L' + line + ')'
const code = value => '\x60' + value + '\x60'
const row = fields => '| ' + fields.join(' | ') + ' |'

function replace(file, key, body) {
  const text = files.get(file) ?? read(file)
  const start = '<!-- ' + key + ' -->'
  const end = '<!-- /' + key + ' -->'
  assert.equal(text.split(start).length, 2, file + ' missing or duplicate ' + start)
  assert.equal(text.split(end).length, 2, file + ' missing or duplicate ' + end)
  assert(text.indexOf(start) < text.indexOf(end))
  files.set(file, text.slice(0, text.indexOf(start)) + start + '\n' + body + '\n' + text.slice(text.indexOf(end)))
}

const schemas = new Map()
const locations = new Map()
let path
for (const [offset, line] of source.split('\n').entries()) {
  const schema = /^ {6}"(\w+)": \{$/.exec(line)?.[1]
  if (!path && schema && Object.hasOwn(components.schemas, schema)) schemas.set(schema, offset + 1)
  const endpoint = /^ {4}"(\/[^"]+)": \{$/.exec(line)?.[1]
  if (endpoint) path = endpoint
  const method = /^ {6}"(get|post)": \{$/.exec(line)?.[1]
  if (method && path) locations.set(method + ' ' + path, offset + 1)
}
assert.deepEqual([...schemas.keys()], Object.keys(components.schemas))

function shape(schema) {
  if (schema.$ref) {
    const name = schema.$ref.split('/').at(-1)
    assert(schemas.has(name))
    return link(name, schemas.get(name))
  }
  if (schema.anyOf) return schema.anyOf.map(shape).join(' or ')
  if (schema.items) return 'List of ' + shape(schema.items)
  assert(schema.type)
  return schema.type
}
const payload = item => shape(item.content['application/json'].schema)
const operations = Object.entries(paths).flatMap(([url, methods]) =>
  Object.entries(methods).map(([method, operation]) => ({ url, method, operation })))

function endpointRow({ url, method, operation }) {
  const line = locations.get(method + ' ' + url)
  assert(line)
  const parameters = (operation.parameters ?? []).map(p => p.in + ' ' + code(p.name) + (p.required ? '*' : ''))
  const results = Object.entries(operation.responses).filter(([status]) => status.startsWith('2'))
  const security = (operation.security ?? []).map(policy => Object.keys(policy).join(' + '))
  return row([
    link(code(method.toUpperCase() + ' ' + url), line) + ' · ' + code(operation.operationId),
    parameters.join(', ') || '—', operation.requestBody ? payload(operation.requestBody) : '—',
    results.map(([status, reply]) => status + ' ' + payload(reply)).join('<br>'), security.join(' or ') || '—',
  ])
}

// Keep each workflow's readable rules and generated routes together. A selector
// omits the /api prefix and path variables, so reads, writes and receipts can
// be listed in workflow order without copying the OpenAPI schemas.
const families = new Map()
for (const item of operations) {
  const key = item.url.replace(/^\/(?:api\/)?/, '').replace(/\/\{[^}]+\}/g, '')
  if (!families.has(key)) families.set(key, [])
  families.get(key).push(item)
}
const owners = new Map()
const menu = []
const categories = []
for (const domain of groups) {
  const file = directory + domain + '.md'
  const text = read(file)
  categories.push(text)
  const name = text.match(/^# (.+)$/m)[1]
  menu.push('### [' + name + '](' + domain + '.md)\n')
  const sections = read(file).split(/^## /m).slice(1)
  const links = []
  for (const section of sections) {
    const title = section.split('\n', 1)[0]
    if (title === 'HTTP operations') continue
    const slug = title.toLowerCase().replace(/[^a-z0-9 -]/g, '').replaceAll(' ', '-')
    const selectors = [...section.matchAll(/^<!-- routes (.+) -->$/gm)]
    assert.equal(selectors.length, 1, file + ' needs one route list for ' + title)
    const endpoints = selectors[0][1].split(' ').flatMap(key => {
      assert(families.has(key), file + ' unknown route family ' + key)
      assert(!owners.has(key), key + ' already belongs to ' + owners.get(key))
      owners.set(key, title)
      return families.get(key)
    })
    menu.push('- [' + title + '](' + domain + '.md#' + slug + ')')
    links.push('[' + title + '](#' + slug + ')')
    replace(file, 'operations ' + slug, [
      '| Method, path and operation | Parameters | Body | Success responses | Transport security |',
      '| --- | --- | --- | --- | --- |', ...endpoints.map(endpointRow),
    ].join('\n'))
  }
  menu.push('')
  replace(file, 'workflows', links.join(' · '))
}
for (const key of families.keys()) assert(owners.has(key), 'Assign an API workflow to ' + key)

replace(index, 'menu', menu.join('\n').trim())
const named = Object.entries(PORTAL_CONTRACTS).flatMap(([service, actions]) => Object.keys(actions).map(action => service + '.' + action))
const names = (text, regex) => Array.from(text.matchAll(regex), match => match[1]).sort()
assert.deepEqual(names(categories.join('\n'), /^\| \x60([\w.]+)\x60 \|/gm), named.sort(), 'Review service coverage and evidence')
const posts = operations.filter(item => item.method === 'post').map(item => item.url)
assert.deepEqual(names(read('docs/code-owners/notifications.md'), /^\| \x60(\/[^\x60]+)\x60 \|/gm), posts.sort(), 'Review notification coverage')
replace(index, 'inventory', [named.length + ' named operations', operations.length + ' HTTP operations across ' +
  Object.keys(paths).length + ' paths', schemas.size + ' schemas'].join(' · '))
const schemaLine = source.split('\n').findIndex(line => line.startsWith('    "schemas":')) + 1
assert(schemaLine > 0)
replace(index, 'definitions', link('Full OpenAPI contract', 1) + ' · ' + link('Schema definitions', schemaLine))
for (const [file, text] of files) {
  if (read(file) === text) continue
  if (process.argv.includes('--write')) writeFileSync(file, text)
  else throw new Error(file + ' is stale. Run node scripts/api-reference.mjs --write and review the changes.')
}
console.log('API reference and notification coverage verified.')
