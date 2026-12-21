import { exerciseTitle, wrapText } from '../../utils/reportText.js'
import { divider, ink, line, muted, panel, purple, reportHeader, reportPage, text } from '../../utils/reportPage.jsx'
import StrengthProgressChart from './StrengthProgressChart.jsx'
import { progressNumber, progressSummary, progressChange } from './progressChart.js'
import { formatDate, formatTimestamp } from '../../utils/date.js'
import { renderReportPdf } from '../../utils/reportPdf.js'

const rowHeight = 66
const columns = [64, 506, 726, 936]
const printColors = { grid: line, axis: muted, label: ink, point: 'white', start: '#ec086d', end: '#4b2cc1', ring: 'white' }

function exerciseHeader(exercise, header) {
  const { latest, change } = progressSummary(exercise)
  const stats = [
    ['Latest load', progressNumber(latest) + ' kg'],
    ['Change', progressChange(change) + ' kg'],
    ['Records', exercise.points.length],
  ]
  const rows = [...header.rows]
  let y = header.y
  const title = exerciseTitle(exercise.name)
  const lines = wrapText(title, 36)
  const compact = lines.length > 5
  for (const name of compact ? wrapText(title, 64) : lines) {
    rows.push(text(64, y + 26, name, compact ? 19 : 31, purple, true))
    y += compact ? 25 : 38
  }
  y += 12
  rows.push(panel(y, 104))
  stats.forEach(([label, value], i) => {
    const x = 92 + i * 282
    rows.push(text(x, y + 38, label, 21, muted), text(x, y + 76, value, 26, ink, true))
  })
  rows.push(<StrengthProgressChart exercise={exercise} printColors={printColors} x="64" y={y + 118} width="872" height="272" />)
  return { rows, tableTop: y + 436 }
}

function tableRow(values, y, heading = false) {
  return <g>
    {values.map((value, i) => <text key={i} x={columns[i]} y={y} fill={heading ? muted : ink}
      fontSize={heading ? 20 : 23} fontWeight={!heading && !i ? 700 : 400} textAnchor={i ? 'end' : 'start'}>{value}</text>)}
    {divider(y + 16)}
  </g>
}

export function progressReportPages(client, { at = new Date().toISOString(), timeZone } = {}) {
  const pages = []
  const header = reportHeader(client.name, formatTimestamp(at, timeZone), 20)
  for (const exercise of client.strengthProgress ?? []) {
    if (!exercise.points?.length) continue
    const { rows, tableTop } = exerciseHeader(exercise, header)
    const firstRow = tableTop + 104
    const rowsPerPage = Math.max(1, 1 + Math.floor((1270 - firstRow) / rowHeight))
    for (let offset = 0; offset < exercise.points.length; offset += rowsPerPage) {
      const page = [...rows, text(64, tableTop, offset ? 'Recorded loads (continued)' : 'Recorded loads', 31, purple, true),
        tableRow(['Date', 'Load (kg)', 'Sets', 'Reps'], tableTop + 46, true)]
      exercise.points.slice(offset, offset + rowsPerPage).forEach((point, index) => {
        page.push(tableRow([formatDate(point.date), progressNumber(point.load), point.sets ?? exercise.sets ?? '—',
          point.reps ?? exercise.reps ?? '—'], firstRow + index * rowHeight))
      })
      pages.push(page)
    }
  }
  if (!pages.length) throw new Error('No completed exercise loads are available to export.')
  return pages.map((rows, i) => reportPage('Progress report', rows, i + 1, pages.length))
}

export async function progressReportPdf(client, options) {
  return renderReportPdf(progressReportPages(client, options), `${client.name} - Progress Report`)
}
