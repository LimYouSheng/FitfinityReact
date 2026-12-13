import { useId, useLayoutEffect, useRef, useState } from 'react'
import StatusBadge from '../../components/StatusBadge.jsx'

// Keep the badge with the final word, even when a long name needs an ellipsis.
// A CSS line clamp alone would hide the status along with the overflow.
function parts(label) {
  const split = label.lastIndexOf(' ') + 1
  return [label.slice(0, split), label.slice(split)]
}

function fitName(heading, name) {
  const probe = heading.cloneNode(true)
  probe.removeAttribute('id')
  probe.querySelector('[id]').removeAttribute('id')
  const width = heading.clientWidth
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', width: width + 'px' })
  const suffix = probe.querySelector('.exercise-name-tail')
  const prefix = probe.querySelector('.exercise-name-prefix')
  const limit = parseFloat(getComputedStyle(heading).lineHeight) * 2 + 1
  heading.after(probe)
  try {
    function fits(text) {
      const [start, end] = parts(text)
      prefix.textContent = start
      suffix.firstChild.textContent = end
      return probe.clientHeight <= limit && probe.scrollWidth <= width
    }
    if (fits(name)) return name
    const characters = Array.from(name)
    const shorten = length => characters.slice(0, length).join('').trimEnd() + '…'
    let low = 0, high = characters.length
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2)
      if (fits(shorten(mid))) low = mid
      else high = mid
    }
    return shorten(low)
  } finally { probe.remove() }
}

export default function ExerciseHeading({ name, inactive }) {
  const ref = useRef(null)
  const statusId = useId()
  const [display, setDisplay] = useState(name)
  useLayoutEffect(() => {
    const heading = ref.current
    const measure = () => {
      if (heading.clientWidth) setDisplay(fitName(heading, name))
    }
    measure()
    if (!globalThis.ResizeObserver) return
    const observer = new ResizeObserver(measure)
    observer.observe(heading)
    document.fonts?.addEventListener('loadingdone', measure)
    return () => { observer.disconnect(); document.fonts?.removeEventListener('loadingdone', measure) }
  }, [name, inactive])
  const [prefix, tail] = parts(display)
  return <h2 className="exercise-name" title={name} aria-label={name} aria-describedby={statusId} ref={ref}>
    <span className="exercise-name-prefix">{prefix}</span><span className="exercise-name-tail"><span>{tail}</span>
      <span id={statusId}><StatusBadge tone={inactive ? 'neutral' : 'green'}>{inactive ? 'Inactive' : 'Active'}</StatusBadge></span>
    </span>
  </h2>
}
