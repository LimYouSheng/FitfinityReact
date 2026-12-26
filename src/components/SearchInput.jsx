import { useState } from 'react'
import { searchText } from '../utils/validation.js'

// HTML counts UTF-16 units. The API allows that many Unicode code points,
// so reserve two units per character and apply the exact bound on commit.
export default function SearchInput({ limit, value, onQuery, onKeyDown, ...props }) {
  const [composition, setComposition] = useState(null)
  const commit = input => {
    const text = Array.from(searchText(input.value))
    if (text.length > limit) {
      // Discard only excess inserted text, preserving any suffix after the caret.
      const end = Array.from(searchText(input.value.slice(0, input.selectionStart))).length
      const overflow = text.length - limit
      const start = Math.max(0, end - overflow)
      text.splice(start, overflow)
      input.value = text.join('')
      const caret = text.slice(0, start).join('').length
      input.setSelectionRange(caret, caret)
    }
    onQuery(text.join(''))
  }

  return <input {...props} maxLength={limit * 2} value={composition ?? value}
    onKeyDown={event => { if (composition === null && !event.nativeEvent.isComposing) onKeyDown?.(event) }}
    onCompositionStart={event => setComposition(event.currentTarget.value)}
    onCompositionEnd={event => { setComposition(null); commit(event.currentTarget) }}
    onChange={event => {
      if (composition !== null || event.nativeEvent.isComposing) setComposition(event.currentTarget.value)
      else commit(event.currentTarget)
    }} />
}
