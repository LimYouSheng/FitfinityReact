import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { PortalData } from './usePortalData.js'

// Authorizing/preparing never launches a device action. Keep the final native
// share on a second explicit click, and discard late results after source changes.
export default function useReportSharing(selection, source, prepare) {
  const services = useContext(PortalData)?.services
  const enabled = Boolean(services?.prepareReportSharing)
  const key = JSON.stringify({ selection, source })
  // A new selection must check current content even when the same options
  // were authorized earlier. The service still owns any interrupted receipt.
  const review = useMemo(() => ({ key, services, prepare }), [key, services, prepare])
  const current = useRef(review)
  const mounted = useRef(true)
  const acting = useRef(false)
  const [state, setState] = useState(null)
  current.current = review
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const result = state?.review === review ? state : null
  const authorize = async (retry = false) => {
    if (!enabled || acting.current) return
    acting.current = true
    setState({ review, busy: true })
    try {
      const value = await (retry ? services.retryReportSharing(selection) : services.prepareReportSharing(selection))
      if (!mounted.current || current.current !== review) return
      const file = await prepare(value.inputs)
      const message = selection.kind === 'progress' ? 'Tap Share again to send or save your PDF.'
        : selection.recordingVersion ? 'Tap Share files to send your approved report.'
          : 'Review your report, then tap Share PDF.'
      if (mounted.current && current.current === review) setState({ review, file, inputs: value.inputs, message })
    } catch (error) {
      if (mounted.current && current.current === review) setState({ review, pending: error.code === 'APPROVAL_PENDING',
        retry: error.code === 'SAVE_UNCERTAIN', failed: error.code !== 'APPROVAL_PENDING', message: error.code === 'APPROVAL_PENDING' ? 'Waiting for Owner approval.' : error.message })
    } finally {
      acting.current = false
      if (mounted.current && current.current !== review) setState(null)
    }
  }
  // The active check blocks another tap until it settles. Only the reviewed
  // input may use the resulting file, feedback or retry state.
  return { enabled, file: result?.file, inputs: result?.inputs, busy: Boolean(state?.busy), message: result?.message,
    pending: result?.pending, retry: result?.retry, failed: result?.failed, authorize,
    reset: () => setState(null) }
}
