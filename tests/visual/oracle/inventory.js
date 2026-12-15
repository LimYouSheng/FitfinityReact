import { readFileSync } from 'node:fs'

const themes = ['dark', 'light']
const workflows = JSON.parse(readFileSync(new URL('./screens.json', import.meta.url)))

// A workflow owns its state and title. Each PDF reference owns only its page
// and code. Keep any different PDF captions as metadata, never as a second test.
export function sourcePages(records) {
  const states = new Set()
  return records.flatMap(({ state, title, ...sources }) => {
    if (!Number.isInteger(state) || states.has(state) || !title) throw new Error('Invalid or repeated workflow ' + state)
    states.add(state)
    if ((sources.dark ?? sources.light)?.page !== state) throw new Error('Workflow has no canonical page ' + state)
    return Object.entries(sources).map(([theme, source]) => {
      if (!themes.includes(theme) || Object.keys(source).some(key => !['code', 'page', 'sourceTitle'].includes(key))) {
        throw new Error('Unknown or conflicting Oracle reference for state ' + state)
      }
      return { ...source, state, title, theme }
    })
  })
}

export const screens = sourcePages(workflows)

export function themeScreens(theme, catalog = screens) {
  if (!themes.includes(theme)) throw new Error('Unknown Oracle theme')
  const byState = new Map(), pages = new Set(), codes = new Set()
  for (const source of catalog) {
    if (!themes.includes(source.theme)) throw new Error('Unknown source theme')
    const pair = byState.get(source.state) ?? new Map()
    if (pair.has(source.theme)) throw new Error('Duplicate Oracle state ' + source.state + ' for ' + source.theme)
    if (!Number.isInteger(source.page) || pages.has(source.page)) throw new Error('Conflicting Oracle page ' + source.page)
    if (!/^[A-Z]+-[A-Z0-9]+$/.test(source.code) || codes.has(source.code)) throw new Error('Conflicting Oracle code ' + source.code)
    pages.add(source.page)
    codes.add(source.code)
    pair.set(source.theme, source)
    byState.set(source.state, pair)
  }
  return Array.from(byState.values(), pair => {
    const source = pair.get(theme) ?? pair.values().next().value
    const suffix = source.theme === theme ? '' : '-' + theme
    return { ...source, sourceTheme: source.theme, theme, filename: source.page + '-' + source.code + suffix + '.png' }
  }).sort((a, b) => a.state - b.state)
}
