import { useRef, useState } from 'react'
import { refreshedScope, rejectedInlineEdit, unavailableReview, unsavedEdits } from '../app/rejectedReview.js'
import { useNotifications } from '../components/NotificationProvider.jsx'
import useReviewLifetime from './useReviewLifetime.js'

/** A rejected version may be replaced only by a fresh read for the same editor.
 * The caller keeps its draft and presents the new values on the next decision. */
export default function useConflictReview(subject, id, read, onRead) {
  const begin = useReviewLifetime(false, id)
  const { notify } = useNotifications()
  const [state, setState] = useState(null)
  const current = useRef(null)
  const [retired, setRetired] = useState(false)
  const reset = () => { current.current = null; setState(null); setRetired(false) }
  const refresh = async (version, rejected = false) => {
    if (!id || !read) return null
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
      if (!active() || current.current !== attempt) return null
      // A new profile scope replaces this editor. Report the rejection once,
      // without a second read or a comparison across different access rights.
      if (record === refreshedScope) {
        if (rejected) notify({ tone: 'error', message: unsavedEdits(`The ${subject} changed`) })
        return null
      }
      if (record?.id === id && record.version === version) unchanged = true
      if (record?.id === id && record.version > version) {
        onRead?.(record)
        setState({ version, record })
        if (rejected) notify({ tone: 'error', message: unsavedEdits(`The ${subject} changed`) })
        return record
      }
    }
    if (!active() || current.current !== attempt) return null
    setState({ version })
    notify({ tone: 'error', message: unchanged
      ? unsavedEdits(`The ${subject} changed or is read-only`)
      : unavailableReview(subject) })
    return null
  }
  return {
    reset, latest: state?.record, refresh,
    onRetired: () => setRetired(true),
    canCompare: retired || Boolean(state?.record),
    // A background read cannot authorize a new version. Only a refused
    // submission or a retired confirmation starts a new, explicit comparison.
    currentFor(version, checked) {
      const latest = id && state?.record?.id === id && state.record.version >= version ? state.record : null
      if ((retired || latest) && id && checked?.id === id && checked.version > version &&
          (!latest || checked.version > latest.version)) return checked
      return latest
    },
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
