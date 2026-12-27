import { expect, it } from 'vitest'
import { hasChanges } from './edits.js'

it('matches restored form fields and distinguishes added, removed and reordered rows', () => {
  const fields = { enabled: false, rows: [{ id: 1 }, { id: 2 }] }
  expect(hasChanges(fields, { rows: [{ id: 1 }, { id: 2 }], enabled: false })).toBe(false)
  expect(hasChanges(fields, { ...fields, enabled: true })).toBe(true)
  expect(hasChanges(fields, { ...fields, rows: fields.rows.slice(1) })).toBe(true)
  expect(hasChanges(fields, { ...fields, rows: [...fields.rows].reverse() })).toBe(true)
  expect(hasChanges(fields, { ...fields, rows: [...fields.rows, { id: 3 }] })).toBe(true)
})

it('compares uploaded files by identity', () => {
  const file = new File(['a'], 'initial.png')
  expect(hasChanges({ file }, { file })).toBe(false)
  expect(hasChanges({ file }, { file: new File(['b'], file.name) })).toBe(true)
})
