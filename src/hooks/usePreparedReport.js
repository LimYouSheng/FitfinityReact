import { useEffect, useMemo, useState } from 'react'

// Equivalent snapshots do not re-render a PDF on the portal's clock refresh.
// A changed selection invalidates the old file immediately, including before
// its effect runs. Returning to earlier choices creates a new input object,
// so the prior file cannot become current while the new review is pending.
export default function usePreparedReport(prepare, source, enabled = true) {
  const key = JSON.stringify(source)
  const input = useMemo(() => JSON.parse(key), [key])
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!enabled) return
    let active = true
    Promise.resolve().then(() => active ? prepare(input) : null).then(file => {
      if (active) setResult({ input, prepare, attempt, file, error: '' })
    }).catch(error => {
      if (active) setResult({ input, prepare, attempt, file: null, error: error.message || 'The PDF could not be prepared.' })
    })
    return () => { active = false }
  }, [prepare, input, attempt, enabled])
  const current = enabled && result?.input === input && result.prepare === prepare && result.attempt === attempt ? result : null
  return { file: current?.file ?? null, error: current?.error ?? '', preparing: enabled && !current, retry: () => setAttempt(value => value + 1) }
}
