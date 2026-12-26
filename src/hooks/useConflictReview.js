import { useRef, useState } from 'react'
import { rejectedInlineEdit, unavailableReview, unsavedEdits } from '../app/rejectedReview.js'
import { useNotifications } from '../components/NotificationProvider.jsx'
import useReviewLifetime from './useReviewLifetime.js'

/** A rejected version may be replaced only by a fresh read for the same editor.
 * The caller keeps its draft and presents the new values on the next decision. */
export default function useConflictReview(subject, id, read, onRead) {
  const begin = useReviewLifetime(false, id)
  const { notify } = useNotifications()
  const [state, setState] = useState(null)
  const current = useRef(null)
  const reset = () => { current.current = null; setState(null) }
  const refresh = async (version, rejected = false) => {
    const active = begin()
    const attempt = {}
    current.current = attempt
    setState({ version, reading: true })
    let unchanged = false
    for (let index = 0; index < 2; index++) {
      let record
      try { record = await read() } catch (error) {
        if ([401, 403, 404].includes(error.status) || error.resourceDenied) break
      }
      if (!active() || current.current !== attempt) return
      if (record?.id === id && record.version === version) unchanged = true
      if (record?.id === id && record.version > version) {
        onRead?.(record)
        setState({ version, record })
        if (rejected) notify({ tone: 'error', message: unsavedEdits(`The ${subject} changed`) })
        return
      }
    }
    if (!active() || current.current !== attempt) return
    setState({ version })
    notify({ tone: 'error', message: unchanged
      ? unsavedEdits(`The ${subject} changed or is read-only`)
      : unavailableReview(subject) })
  }
  return {
    reset, latest: state?.record,
    async rejected(error, version) {
      if (!id || !rejectedInlineEdit(error)) return false
      if (read) await refresh(version, true)
      else notify({ tone: 'error', message: unsavedEdits(`The ${subject} changed`) })
      return true
    },
    // After an unsuccessful read, Save only refreshes the review. It cannot
    // dispatch the rejected version or automatically commit the replacement.
    needsRead() {
      if (!state || state.record) return false
      if (!state.reading) void refresh(state.version)
      return true
    },
  }
}
