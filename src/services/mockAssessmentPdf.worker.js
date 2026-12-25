// Static demo only. Keep PDF parsing off the UI thread and use the same paper layout as the API.
import { rgb, ParseSpeeds, PDFDocument, PDFCheckBox, PDFTextField } from '@cantoo/pdf-lib'
import { unicodeAppearance } from './assessmentPdfText.js'
import layouts from '../app/assessmentPaperLayouts.json'
import { ASSESSMENT_FORMS, saveAssessment } from '../app/assessmentForms.js'
import { encodeFormFiles, formFiles } from '../utils/formPdfFiles.js'

const fail = () => { throw new Error('Choose the original digital PDFs for this client with unchanged filenames.') }
const date = value => value?.split('-').reverse().join('/') ?? ''
const identity = (person, form) => JSON.stringify(['fitfinity-demo', person.id, form.id, form.version])

function fields(form) {
  const pages = layouts[form.id]
  const existing = new Set(pages.flatMap(page => page.fields.map(field => field.id)))
  return pages.flatMap((page, pageIndex) => {
    const items = [...page.fields]
    if (!pageIndex) {
      for (const [id, rect] of [['$name', [36, 12, 260, 12]], ['$date', [310, 12, 130, 12]], ['$birthday', [448, 12, 130, 12]]]) {
        if (!existing.has(id)) items.push({ id, rect })
      }
    }
    return items.map((item, i) => ({ ...item, pageIndex, height: page.height, key: 'ff_' + pageIndex + '_' + i }))
  })
}

export async function createDemoAssessmentPdf(person, day, base, form) {
  const response = await fetch(base + 'assessment-forms/' + form.source)
  if (!response.ok) throw new Error('Could not load the original assessment PDF.')
  // The dedicated worker can process a full template without yielding to UI paint
  // between small batches of widgets, including the four-page health questionnaire.
  const pdf = await PDFDocument.load(await response.arrayBuffer(), { parseSpeed: ParseSpeeds.Fast })
  const sheet = pdf.getForm()
  const answers = { ...person.assessments[form.id]?.answers, $name: person.name, $date: date(day), $birthday: date(person.birthday) }
  for (const item of fields(form)) {
    const [x, top, width, height] = item.rect
    const options = { x, y: item.height - top - height, width, height, borderWidth: 0, backgroundColor: undefined }
    if (!item.id.startsWith('$')) {
      options.borderColor = rgb(0.36, 0.44, 0.72)
      options.borderWidth = 0.6
    }
    const page = pdf.getPage(item.pageIndex)
    if (item.kind === 'check') {
      const check = sheet.createCheckBox(item.key)
      check.addToPage(page, options)
      if (answers[item.id] === item.value) check.check()
    } else {
      const text = sheet.createTextField(item.key)
      if (['area', 'cell'].includes(item.kind)) text.enableMultiline()
      if (item.id.startsWith('$')) text.enableReadOnly()
      text.addToPage(page, options)
      text.setFontSize(8)
      const value = String(answers[item.id] ?? '')
      // pdf-lib counts UTF-16 units while the registry and import count code points.
      text.setMaxLength(Math.max(4000, value.length))
      text.setText(value)
      if (/[^\p{ASCII}]/u.test(value)) await unicodeAppearance(pdf, sheet, text, value, width, height)
    }
  }
  const tag = sheet.createTextField('fitfinity_identity')
  tag.setText(identity(person, form))
  tag.enableReadOnly()
  return new File([await pdf.save({ objectsPerTick: 1500 })], form.source, { type: 'application/pdf' })
}

async function decode(person, day, files) {
  const rows = []
  for (const file of formFiles(files)) {
    const form = ASSESSMENT_FORMS.find(item => item.source === file.name)
    if (!form || rows.some(row => row.formId === form.id)) fail()
    const pdf = await PDFDocument.load(await file.arrayBuffer(), { throwOnInvalidObject: true, parseSpeed: ParseSpeeds.Fast })
    const sheet = pdf.getForm()
    const expected = fields(form)
    if (sheet.getTextField('fitfinity_identity').getText() !== identity(person, form)
      || sheet.getFields().length !== expected.length + 1 || pdf.getPageCount() !== layouts[form.id].length) fail()
    const answers = {}
    for (const { id, key, kind, value } of expected) {
      const input = sheet.getField(key)
      if (!(kind === 'check' ? input instanceof PDFCheckBox : input instanceof PDFTextField)) fail()
      if (id.startsWith('$')) continue
      const answer = kind === 'check' ? (input.isChecked() ? value : '') : input.getText()?.trim()
      if (!answer) continue
      if (Array.from(answer).length > 4000 || (Object.hasOwn(answers, id) && answers[id] !== answer)) fail()
      answers[id] = answer
    }
    const draft = saveAssessment(form.id, { answers, date: day, assessor: 'Demo' }, undefined, { completed: false })
    rows.push({ filename: file.name, formId: form.id, title: form.title, status: 'replace', changes: draft.answers })
  }
  return rows
}

self.onmessage = async ({ data: { person, day, base, files } }) => {
  try {
    if (files) return self.postMessage({ value: await decode(person, day, files) })
    const originals = []
    for (const form of ASSESSMENT_FORMS) originals.push(await createDemoAssessmentPdf(person, day, base, form))
    self.postMessage({ value: await encodeFormFiles(originals) })
  } catch {
    self.postMessage({ error: files ? 'Use the original digital PDFs for this client with unchanged filenames.' : 'The forms could not be prepared.' })
  }
}
