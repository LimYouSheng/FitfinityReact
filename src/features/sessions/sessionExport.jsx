import { renderToStaticMarkup } from 'react-dom/server'
import { packageForRecord } from '../../app/clientPackages.js'
import { isOpenSession, sessionSequence } from '../../app/sessionRules.js'
import { formatDayMonth, weekday } from '../../utils/date.js'
import { wrapText } from '../../utils/reportText.js'
import { renderReportPdf } from '../../utils/reportPdf.js'
import { exerciseTitle } from './recordingFormat.js'

const ink = '#202438', purple = '#502698', muted = '#535974', line = '#dfe2ef'
const text = (x, y, value, size = 24, fill = ink, bold = false, anchor = 'start') =>
  <text x={x} y={y} fontSize={size} fill={fill} fontWeight={bold ? 700 : 400} textAnchor={anchor}>{value}</text>
const date = value => value ? formatDayMonth(value) + ' ' + value.slice(0, 4) : '—'
const divider = y => <path d={`M64 ${y}H936`} stroke={line} strokeWidth="2" />

function sheet(rows, page, total) {
  return { width: 1000, height: 1414, svg: renderToStaticMarkup(
    <svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1414" viewBox="0 0 1000 1414" fontFamily="Arial, sans-serif">
      <defs><linearGradient id="brand"><stop stopColor="#ec086d" /><stop offset="1" stopColor="#4b2cc1" /></linearGradient></defs>
      <rect width="1000" height="1414" fill="white" />
      <rect width="1000" height="10" fill="url(#brand)" />
      <g transform="translate(64 48) scale(1.4)" fill="none" strokeWidth="3" strokeLinecap="round">
        <path d="M3 13v10M9 7v22M39 7v22M45 13v10" stroke="#e61072" />
        <path d="M15 4v6a9 9 0 0 0 18 0V4M15 32v-4a9 9 0 0 1 18 0v4" stroke="#6449ac" />
        <circle cx="24" cy="8" r="3.7" fill="#6449ac" />
      </g>
      {text(146, 84, 'OneFitfinity', 32, ink, true)}
      {text(64, 170, 'Session summary', 54, ink, true)}
      {rows.map((row, i) => <g key={i}>{row}</g>)}
      {divider(1320)}
      {text(64, 1366, 'OneFitfinity', 20, muted)}
      {text(936, 1366, `${page} of ${total}`, 20, muted, false, 'end')}
    </svg>,
  ) }
}

const columns = [64, 576, 680, 813, 936]
function cells(lines, y, headings = false) {
  const content = lines.map((column, i) => <g key={i}>{column.map((value, j) =>
    <g key={j}>{text(columns[i], y + j * 30, value, headings ? 20 : 23, headings ? muted : ink, !headings && !i, i ? 'end' : 'start')}</g>)}</g>)
  return { content, height: Math.max(...lines.map(column => column.length)) * 30 }
}

function videoLines(item) {
  const rest = /^\d+$/.test(item.rest) ? item.rest + ' sec' : item.rest
  const columns = [exerciseTitle(item.name), item.weight, item.reps, item.rounds, rest]
    .map((value, i) => wrapText(value || '—', [25, 8, 6, 8, 8][i]))
  const details = (item.customDetails ?? []).flatMap(detail => wrapText(typeof detail === 'string' ? detail : detail.value, 59))
  return { columns, details }
}

function videoLabel(y, number) {
  return <>
    <g transform={`translate(64 ${y - 17}) scale(1.3)`} stroke={purple} strokeWidth="1.5" fill="none">
      <rect x="1" y="3" width="12" height="10" rx="2" /><path d="m13 7 5-3v8l-5-3" />
    </g>
    {text(100, y, 'Video ' + number, 21, purple, true)}
  </>
}

export function sessionSummaryPages({ client, session, summary, videos = [] }) {
  const purchased = packageForRecord(client, session)
  const open = isOpenSession(session)
  const sequence = sessionSequence(session) + (!open && purchased?.total ? ' of ' + purchased.total : '')
  const pages = []
  let rows, y
  function start() {
    rows = [text(936, 224, sequence, 25, purple, true, 'end')]
    pages.push(rows)
    y = 224
    for (const name of wrapText(client.name, 32)) {
      rows.push(text(64, y, name, 32, purple, true))
      y += 40
    }
  }
  start()
  const fields = [
    ['Date', open ? 'Date not set' : weekday(session.date) + ', ' + date(session.date)],
    ['Time (SGT)', open ? 'Time not set' : session.from + ' – ' + session.to],
  ]
  if (purchased) fields.push(['Package', purchased.name || purchased.total + ' Sessions'],
    ['Package validity', date(purchased.startDate) + ' – ' + date(purchased.endDate)])
  const data = fields.map(([label, value]) => [label, wrapText(value, 26)])
  const block = Math.max(...data.map(([, lines]) => lines.length)) * 30 + 58
  rows.push(<rect x="64" y={y} width="872" height={block * fields.length / 2 + 16} fill="#f1f2fb" />)
  data.forEach(([label, lines], i) => {
    const x = i % 2 ? 510 : 92, top = y + 38 + Math.floor(i / 2) * block
    rows.push(text(x, top, label, 21, muted))
    lines.forEach((value, j) => rows.push(text(x, top + 33 + j * 30, value, 23, ink, true)))
  })
  y += block * fields.length / 2 + 76

  if (summary?.trim()) {
    let heading = true
    for (const note of summary.trim().split(/\r?\n/).flatMap(line => wrapText(line, 59))) {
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
  function tableHeader() {
    const headings = [['Exercise'], ['Weight'], ['Reps'], ['Rounds'], ['Rest']]
    rows.push(text(64, y, 'Exercise videos', 31, purple, true),
      cells(headings, y + 46, true).content, divider(y + 60))
    y += 98
  }
  videos.forEach((item, i) => {
    const { columns, details } = videoLines(item)
    const count = Math.max(...columns.map(column => column.length))
    const newPage = y + count * 30 + Math.min(details.length, 5) * 28 + (i ? 92 : 190) > 1300
    if (newPage) start()
    if (!i || newPage) tableHeader()
    for (let offset = 0; offset < count; offset += 22) {
      if (offset) { start(); tableHeader() }
      const part = cells(columns.map(column => column.slice(offset, offset + 22)), y)
      rows.push(part.content, videoLabel(y + part.height + 6, i + 1))
      y += part.height + 40
    }
    for (const value of details) {
      if (y > 1230) {
        start()
        rows.push(videoLabel(y, i + 1))
        y += 34
      }
      rows.push(text(64, y, value, 21, muted))
      y += 28
    }
    rows.push(divider(y - 14))
    y += 28
  })
  if (videos.length) rows.push(text(64, y, 'Match each video number to the start of its filename.', 21, muted))
  return pages.map((page, i) => sheet(page, i + 1, pages.length))
}

export function sessionSummaryPdf(input) {
  return renderReportPdf(sessionSummaryPages(input), input.client.name + ' - Session Summary')
}
