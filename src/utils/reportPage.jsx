import { renderToStaticMarkup } from 'react-dom/server'
import { wrapText } from './reportText.js'

export const ink = '#202438', purple = '#502698', muted = '#535974', line = '#dfe2ef'
export const text = (x, y, value, size = 24, fill = ink, bold = false, anchor = 'start') =>
  <text x={x} y={y} fontSize={size} fill={fill} fontWeight={bold ? 700 : 400} textAnchor={anchor}>{value}</text>
export const divider = y => <path d={`M64 ${y}H936`} stroke={line} strokeWidth="2" />

export function reportHeader(name, caption, captionSize = 25) {
  const rows = [text(936, 224, caption, captionSize, purple, true, 'end')]
  const names = wrapText(name, 25)
  // Give very long joint names the full width below the caption.
  const compact = names.length > 5
  let y = compact ? 260 : 224
  for (const part of compact ? wrapText(name, 72) : names) {
    rows.push(text(64, y, part, compact ? 17 : 32, purple, true))
    y += compact ? 21 : 40
  }
  return { rows, y }
}

export const panel = (y, height) => <rect x="64" y={y} width="872" height={height} fill="#f1f2fb" />

export function reportPage(title, rows, page, total) {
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
      {text(64, 170, title, 54, ink, true)}
      {rows.map((row, i) => <g key={i}>{row}</g>)}
      {divider(1320)}
      {text(64, 1366, 'OneFitfinity', 20, muted)}
      {text(936, 1366, `${page} of ${total}`, 20, muted, false, 'end')}
    </svg>,
  ) }
}
