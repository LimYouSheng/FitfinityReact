// Keep the editable AcroForm value separate from its local, printable Unicode appearance.
// This mirrors backend/app/assessment_pdf_text.py using the same SIL OFL glyph table.
import { PDFHexString } from '@cantoo/pdf-lib'

let glyphs
async function loadGlyphs() {
  const asset = new URL('../../backend/app/assessment_assets/unifont-16.0.04.hex.gz', import.meta.url)
  const response = await fetch(asset)
  if (!response.ok) throw new Error('Could not load the local assessment font.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  const text = bytes[0] === 0x1f && bytes[1] === 0x8b
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : new TextDecoder().decode(bytes)
  return new Map(text.trim().split('\n').map(row => [String.fromCodePoint(parseInt(row.slice(0, 4), 16)), row.slice(5)]))
}

function* lines(text, columns) {
  for (const row of text.replaceAll('\t', '    ').split(/\r\n?|\n/)) {
    let line = [], used = 0
    for (const symbol of row) {
      const label = glyphs.has(symbol) ? symbol : '[U+' + symbol.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') + ']'
      for (const part of label) {
        const glyph = glyphs.get(part)
        const size = glyph.length / 32 // 16 rows of one or two bytes each
        if (used + size > columns) {
          yield line
          line = []
          used = 0
        }
        line.push(glyph)
        used += size
      }
    }
    yield line
  }
}

export async function unicodeAppearance(pdf, sheet, field, text, width, height) {
  glyphs ??= await loadGlyphs()
  const scale = Math.min(0.5, (width - 2) / 16, (height - 2) / 16)
  const commands = ['/Tx BMC /Span << /ActualText ' + PDFHexString.fromText(text) + ' >> BDC']
  if (!field.isReadOnly()) commands.push('0.36 0.44 0.72 RG 0.6 w 0 0.3 m ' + width + ' 0.3 l S')
  let baseline = height - 1 - scale * 16
  for (const line of lines(text, Math.floor((width - 2) / (8 * scale)))) {
    if (baseline < 0) break
    const y = baseline
    baseline -= 18 * scale
    if (!line.length) continue
    let rows = ''
    for (let row = 0; row < 16; row++) {
      for (const glyph of line) {
        const step = glyph.length / 16
        rows += glyph.slice(row * step, (row + 1) * step)
      }
    }
    const pixels = rows.length / 4
    commands.push(`q 0 g ${pixels * scale} 0 0 ${16 * scale} 1 ${y} cm BI /W ${pixels} /H 16 /IM true /BPC 1 /D [1 0] /F /AHx ID\n${rows}>\nEI Q`)
  }
  commands.push('EMC EMC')
  const stream = pdf.context.flateStream(commands.join('\n'), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, width, height] })
  field.acroField.getWidgets()[0].setNormalAppearance(pdf.context.register(stream))
  sheet.markFieldAsClean(field.ref)
}
