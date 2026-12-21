import { divider, ink, muted, panel, purple, reportHeader, reportPage, text } from '../../utils/reportPage.jsx'
import { packageForRecord } from '../../app/clientPackages.js'
import { isOpenSession, sessionSequence } from '../../app/sessionRules.js'
import { formatDayMonth, weekday } from '../../utils/date.js'
import { exerciseTitle, wrapText } from '../../utils/reportText.js'
import { renderReportPdf } from '../../utils/reportPdf.js'

const date = value => value ? formatDayMonth(value) + ' ' + value.slice(0, 4) : '—'

const columns = [116, 576, 680, 813, 936]
function cells(lines, y, headings = false) {
  const content = lines.map((column, i) => <g key={i}>{column.map((value, j) =>
    <g key={j}>{text(columns[i], y + j * 30, value, headings ? 20 : 23, headings ? muted : ink, !headings && !i, i ? 'end' : 'start')}</g>)}</g>)
  return { content, height: Math.max(...lines.map(column => column.length)) * 30 }
}

function exerciseLines(item) {
  const rest = /^\d+$/.test(item.rest) ? item.rest + ' sec' : item.rest
  const columns = [exerciseTitle(item.name), item.weight, item.reps, item.rounds, rest]
    .map((value, i) => wrapText(value || '—', [23, 8, 6, 8, 8][i]))
  const details = (item.customDetails ?? []).flatMap(detail => wrapText(typeof detail === 'string' ? detail : detail.value, 59))
  return { columns, details }
}

export function sessionSummaryPages({ client, session, summary, videos = [] }) {
  const purchased = packageForRecord(client, session)
  const open = isOpenSession(session)
  const sequence = sessionSequence(session) + (!open && purchased?.total ? ' of ' + purchased.total : '')
  const pages = []
  let rows, y
  function start() {
    const header = reportHeader(client.name, sequence)
    rows = header.rows
    y = header.y
    pages.push(rows)
  }
  start()
  const fields = [
    ['Date', open ? 'Date not set' : weekday(session.date) + ', ' + date(session.date)],
    ['Time (SGT)', open ? 'Time not set' : session.from + ' – ' + session.to],
  ]
  if (purchased) fields.push(['Package', purchased.name || purchased.total + ' Sessions'],
    ['Package validity', date(purchased.startDate) + ' – ' + date(purchased.endDate)])
  const panelTop = y
  const metadata = []
  for (let offset = 0; offset < fields.length; offset += 2) {
    const pair = fields.slice(offset, offset + 2).map(([label, value]) => [label, wrapText(value, 29)])
    pair.forEach(([label, lines], i) => {
      const x = i ? 510 : 92
      metadata.push(text(x, y + 38, label, 21, muted))
      lines.forEach((value, j) => metadata.push(text(x, y + 71 + j * 30, value, 23, ink, true)))
    })
    y += Math.max(...pair.map(([, lines]) => lines.length)) * 30 + 58
  }
  rows.push(panel(panelTop, y - panelTop + 16), ...metadata)
  y += 76

  if (summary?.trim()) {
    let heading = true
    for (const note of summary.trim().split(/\r?\n/).flatMap(line => wrapText(line, 68))) {
      if (y > 1270) { start(); heading = true }
      if (heading) {
        heading = false
        rows.push(text(64, y, 'Session notes', 31, purple, true))
        y += 47
      }
      rows.push(text(64, y, note))
      y += 36
    }
    y += 24
  }
  let needsHeader = true
  function tableHeader() {
    needsHeader = false
    const headings = [['Exercise'], ['Weight'], ['Reps'], ['Rounds'], ['Rest']]
    rows.push(text(64, y, 'Recorded exercises', 31, purple, true), text(64, y + 46, 'No.', 20, muted),
      cells(headings, y + 46, true).content, divider(y + 62))
    y += 104
  }
  videos.forEach((item, i) => {
    const { columns, details } = exerciseLines(item)
    const count = Math.max(...columns.map(column => column.length))
    const newPage = y + count * 30 + Math.min(details.length, 5) * 28 + (needsHeader ? 104 : 0) > 1290
    if (newPage) start()
    if (needsHeader || newPage) tableHeader()
    // The row number matches the selected file order, even after a clip is deselected.
    for (let offset = 0; offset < count; offset += 22) {
      if (offset) { start(); tableHeader() }
      const part = cells(columns.map(column => column.slice(offset, offset + 22)), y)
      rows.push(text(64, y, i + 1, 23, muted), part.content)
      y += part.height
    }
    for (const value of details) {
      if (y > 1260) {
        start()
        needsHeader = true
        rows.push(text(64, y, `Exercise ${i + 1} (continued)`, 25, purple, true))
        y += 40
      }
      rows.push(text(116, y, value, 21, muted))
      y += 28
    }
    rows.push(divider(y - 5))
    y += 36
  })
  return pages.map((page, i) => reportPage('Session summary', page, i + 1, pages.length))
}

export function sessionSummaryPdf(input) {
  return renderReportPdf(sessionSummaryPages(input), input.client.name + ' - Session Summary')
}
