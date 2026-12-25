import { useRef, useState } from 'react'
import { useNotifications } from '../components/NotificationProvider.jsx'
import useReviewLifetime from './useReviewLifetime.js'

/** A rejected version may be replaced only by a fresh read for the same editor.
 * The caller keeps its draft and presents the new values on the next decision. */
export default function useConflictReview(id, read, onRead) {
  const begin = useReviewLifetime(false, id)
  const { notify } = useNotifications()
  const [state, setState] = useState(null)
  const current = useRef(null)
  const reset = () => { current.current = null; setState(null) }
  const refresh = async version => {
    const active = begin()
    const attempt = {}
    current.current = attempt
    setState({ version, reading: true })
    for (let index = 0; index < 2; index++) {
      let record
      try { record = await read() } catch (error) {
        if ([401, 403, 404].includes(error.status) || error.resourceDenied) break
      }
      if (!active() || current.current !== attempt) return
      if (record?.id === id && record.version > version) {
        onRead?.(record)
        setState({ version, record })
        return
      }
    }
    if (!active() || current.current !== attempt) return
    setState({ version })
    notify({ tone: 'error', message: 'We couldn’t load the latest details for review.' })
  }
  return {
    reset, latest: state?.record,
    async rejected(error, version) {
      if (!id || !read || error.commandPending || error.status !== 409 ||
        (error.code && !['state_conflict', 'VERSION_CONFLICT'].includes(error.code))) return
      await refresh(version)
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
