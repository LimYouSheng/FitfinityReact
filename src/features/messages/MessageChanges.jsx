import { isSlotChange } from './messageCopy.js'

// Work only with the historical details already projected for this recipient.
// Current profiles and bookings may have changed, or may no longer be visible.
function changeFor(line, kind) {
  const pair = line.split(' → ')
  if (pair.length !== 2 || !pair.every(value => value.trim())) return null
  let [before, after] = pair
  let label
  if (kind === 'session_transfer') label = isSlotChange(line) ? 'Date & time' : 'Trainer'
  if (kind === 'client_assignment') label = 'Trainer'
  if (kind === 'session_plan') {
    const count = /^(\d+) exercises?$/.exec(after)
    if (/^\d+$/.test(before) && count) {
      label = 'Exercises'
      after = count[1]
    } else {
      const separator = before.lastIndexOf(' · ')
      if (separator !== -1) {
        label = before.slice(0, separator)
        before = before.slice(separator + 3)
      }
    }
  }
  return { label, before, after }
}

function valueText(value) {
  return value.replace(/^(\d{2}\/\d{2}\/\d{4}) · (\d{2}:\d{2}–\d{2}:\d{2})$/, '$1\n$2')
}

function Comparison({ label, before, after }) {
  return <div className="message-change">
    {label && <strong>{label}</strong>}
    <div className="message-comparison">
      <div><span>Before</span><strong>{valueText(before)}</strong></div>
      <div><span>After</span><strong>{valueText(after)}</strong></div>
    </div>
  </div>
}

export default function MessageChanges({ kind, details }) {
  const lines = details ? details.split('\n') : []
  const blocks = []
  for (const line of lines) {
    const change = changeFor(line, kind)
    if (change) blocks.push(change)
    else if (kind === 'session_corrected' && line === 'Late / No-show changed to Completed.') continue
    else if (typeof blocks.at(-1) === 'string') blocks[blocks.length - 1] += '\n' + line
    else blocks.push(line)
  }
  // This event is emitted only for a confirmed Late / No-show correction.
  if (kind === 'session_corrected' && !blocks.some(block => block.after === 'Completed')) {
    blocks.unshift({ before: 'Late / No-show', after: 'Completed' })
  }
  return blocks.map((block, index) => typeof block === 'string'
    ? <p key={index}>{block}</p> : <Comparison key={index} {...block} />)
}
