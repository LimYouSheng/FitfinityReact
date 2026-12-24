import useReturnAfterCoverLoss from '../../hooks/useReturnAfterCoverLoss.js'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { portalResourcePolicy } from '../../services/portalResourcePolicy.js'
import useReadRetention from '../../hooks/useReadRetention.js'
import { portalViewKey } from '../../services/apiPortalViews.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import usePortalData from '../../hooks/usePortalData.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import UnavailablePage from '../placeholders/UnavailablePage.jsx'
import SessionDetailsLoading from './SessionDetailsLoading.jsx'
import ApiSessionDetailsRoute from './ApiSessionDetailsRoute.jsx'

/** A direct authorized detail never depends on inclusion in a cached calendar window. */
export default function ApiSessionEntry({ id, ...actions }) {
  useReadRetention([portalViewKey({ view: 'session', subject: id })])
  const { snapshot, services, noConnection } = usePortalData()
  const { activeEdit } = useEditGuard()
  const { sessionGeneration, serverAt } = snapshot
  const key = portalViewKey({ view: 'session', subject: id })
  const retained = services.peekRead?.({ key })
  const [state, setState] = useState(() => retained ? { id, sessionGeneration, result: retained.value } : null)
  const mounted = useRef(false)
  const request = useRef(0)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const readDetail = useCallback(async (revalidate = false) => {
    const ticket = ++request.current
    try {
      const result = await services.readPortalView({ view: 'session', subject: id, ...(revalidate && { revalidate: true }) })
      if (mounted.current && ticket === request.current) setState({ id, sessionGeneration, result })
      return result.data
    } catch (error) {
      if (mounted.current && ticket === request.current && error.code !== 'READ_SUPERSEDED') setState(previous => ({ id, sessionGeneration, error, result: error.resourceDenied || [401, 403, 404].includes(error.status) || ['SESSION_CHANGED', 'SESSION_EXPIRED', 'SESSION_RECHECK', 'CSRF_REJECTED'].includes(error.code) ? null : previous?.id === id && previous.sessionGeneration === sessionGeneration ? previous.result : null }))
      throw error
    }
  }, [id, sessionGeneration, services])
  useEffect(() => { void readDetail().catch(() => {}) }, [readDetail, serverAt])
  // Assignment changes must reach this screen even while the surrounding
  // portal defers a passive refresh to preserve edits. The authority key
  // remounts only when access changed; an unrelated wake keeps the draft.
  useEffect(() => {
    if (snapshot.user.role !== 'trainer' || !services.observeRead) return
    let active = true, unsubscribe
    Promise.resolve(services.observeRead({ key, onChange: event => {
      if (!active) return
      if (event?.denied) {
        request.current++
        setState({ id, sessionGeneration, error: event.denied, result: null })
      } else if (event?.assignment) void readDetail(true).catch(() => {})
    } })).then(dispose => { if (active) unsubscribe = dispose; else dispose?.() }, () => {})
    return () => { active = false; unsubscribe?.() }
  }, [id, key, readDetail, services, sessionGeneration, snapshot.user.role])
  const current = state?.id === id && state.sessionGeneration === sessionGeneration ? state : retained ? { id, sessionGeneration, result: retained.value } : null
  // Recheck only the visible session. A background check must never replace a
  // draft or repeat a write. Conditional reads still verify current authority.
  const watch = Boolean(current?.result && !activeEdit && !noConnection && (!snapshot.dailyMfa || snapshot.dailyMfa.state === 'ready'))
  useEffect(() => {
    if (!watch) return
    let pending = false
    const timer = setInterval(() => {
      if (pending || document.hidden || navigator.onLine === false) return
      pending = true
      void readDetail(true).catch(() => {}).finally(() => { pending = false })
    }, portalResourcePolicy.sessions.freshFor)
    return () => clearInterval(timer)
  }, [watch, readDetail])
  const denied = useReturnAfterCoverLoss(id, snapshot.user.trainerId && current?.result?.data.session.trainerId === snapshot.user.trainerId, current?.error, actions.navigate)
  if (denied) return <UnavailablePage message="This session is unavailable for your account." />
  return <>
    {current?.error && <FailureFeedback error={current.error} onRecover={() => readDetail(true)} reading retained />}
    {current?.result ? <ApiSessionDetailsRoute key={`${id}/${current.result.scope.authority}`} selectedSession={current.result.data.session} verifiedDetail={current.result.data} viewScope={current.result.scope} readDetail={readDetail} {...actions} /> : <SessionDetailsLoading />}
  </>
}
