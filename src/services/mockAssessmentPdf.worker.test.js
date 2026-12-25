// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { PDFDocument } from '@cantoo/pdf-lib'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import layouts from '../app/assessmentPaperLayouts.json'
import { ASSESSMENT_FORMS } from '../app/assessmentForms.js'
import { encodeFormFiles } from '../utils/formPdfFiles.js'

const worker = { postMessage: vi.fn() }
let renderer
beforeAll(async () => {
  vi.stubGlobal('self', worker)
  vi.stubGlobal('fetch', async url => {
    const path = url instanceof URL ? url : 'public' + url
    return new Response(await readFile(path))
  })
  renderer = await import('./mockAssessmentPdf.worker.js')
})
afterAll(() => vi.unstubAllGlobals())

function checkAppearance(field, text, ink) {
  expect(field.getText()).toBe(text)
  const appearance = field.acroField.getWidgets()[0].getAppearances().normal
  const content = inflateSync(appearance.getContents()).toString('ascii')
  expect(content).toContain('/ActualText')
  expect(content).toContain('BI ')
  expect(content).toContain(ink)
  expect(content).not.toContain('??')
}

it.each(ASSESSMENT_FORMS)('prints Chinese demo fields offline and imports editable text from $id', async definition => {
  const answer = 'Annual 健康检查'
  const person = { name: '陈一', id: 'one', assessments: { health_history: { answers: { physician_visit: answer } } } }
  const day = '2026-11-13'
  const file = await renderer.createDemoAssessmentPdf(person, day, '/', definition)
  expect(file.name).toBe(definition.source)
  const pdf = await PDFDocument.load(await file.arrayBuffer())
  const form = pdf.getForm()
  const name = form.getFields().find(item => item.getText?.() === person.name)
  expect(name.isReadOnly()).toBe(true)
  checkAppearance(name, person.name, '00400000') // First row of the reviewed 陈一 glyphs.
  if (definition.id === 'health_history') {
    const key = layouts.health_history[0].fields.findIndex(item => item.id === 'physician_visit')
    const field = form.getTextField('ff_0_' + key)
    expect(field.isReadOnly()).toBe(false)
    checkAppearance(field, answer, '1020010010400100') // First row of 健康检查 in reading order.
  }
  await worker.onmessage({ data: { person, day, files: await encodeFormFiles([file]) } })
  const result = worker.postMessage.mock.lastCall[0]
  expect(result.error).toBeUndefined()
  expect(result.value).toHaveLength(1)
  expect(result.value[0].formId).toBe(definition.id)
  if (definition.id === 'health_history') expect(result.value[0].changes.physician_visit).toBe(answer)
})
