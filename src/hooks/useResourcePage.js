import { refreshedScope } from '../app/rejectedReview.js'
import { PortalData } from './usePortalData.js'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import usePageState from './usePageState.js'
import useReadRetention from './useReadRetention.js'
import { portalResourcePolicy, readFamily } from '../services/portalResourcePolicy.js'

/** Filter/page identity owns a complete server page; an older reply cannot replace it. */
export default function useResourcePage(filters, resetKey, readPage, revision, queryFor, keyFor, liveInterval = 0, retainMounted = false, initialValue = null, stateKey = 'pagination', deferInvalidation = false) {
  const portal = useContext(PortalData)
  const authoritySensitive = portal?.snapshot?.user?.role === 'trainer'
  const scope = JSON.stringify([portal?.snapshot?.user?.id, portal?.snapshot?.user?.role, portal?.snapshot?.sessionGeneration])
  const inFlight = useRef(null)
  const manualAttempt = useRef(false)
  const settledAttempt = useRef(null)
  const ready = !portal?.snapshot?.dailyMfa || portal.snapshot.dailyMfa.state === 'ready'
  const knownOffline = Boolean(portal?.noConnection)
  // Keep the located page in this mounted list until a filter or page changes.
  // Back navigation restores the numeric page without replaying a creation.
  const [arrival, setArrival] = useState(null)
  const created = filters.created
  const initial = created?.page ? { id: created.id, page: created.page, resetKey } : null
  const location = initial ?? (arrival?.resetKey === resetKey ? arrival : null)
  const [saved, setSaved] = usePageState(stateKey, () => ({ resetKey, page: 1 }))
  useEffect(() => {
    if (created?.page && arrival?.id !== created.id) {
      setArrival({ id: created.id, page: created.page, resetKey })
      setSaved({ resetKey, page: created.page })
    } else if (arrival && arrival.resetKey !== resetKey) setArrival(null)
  }, [created, arrival, resetKey, setSaved])
  const page = location?.page ?? (saved.resetKey === resetKey ? saved.page : 1)
  const setPage = useCallback(next => { setArrival(null); setSaved({ resetKey, page: typeof next === 'function' ? next(page) : next }) }, [page, resetKey, setSaved])
  const key = JSON.stringify(queryFor({ ...filters, page: location ? 1 : page, ...(location && { locate: location.id }) }))
  const expiredOn = useReadRetention(readPage ? [keyFor(JSON.parse(key))] : [])
  const retained = ready && readPage ? portal?.services?.peekRead?.({ key: keyFor(JSON.parse(key)) }) : null
  const cached = retained && !retained.value?.scope?.temporaryCover ? { key, scope, revision, value: { ...retained.value, validatedAt: retained.validatedAt }, attemptedAt: retained.validatedAt } : null
  const [state, setState] = useState(() => cached ?? (ready && initialValue ? { key, scope, revision, value: initialValue, attemptedAt: Date.now() } : null))
  const [retry, setRetry] = useState(0)
  const deferredInvalidation = useRef(null)
  useEffect(() => {
    if (deferInvalidation || !deferredInvalidation.current) return
    const deferred = deferredInvalidation.current
    deferredInvalidation.current = null
    if (deferred.key === key && deferred.scope === scope) setRetry(value => value + 1)
  }, [deferInvalidation, key, scope])
  const observeRead = portal?.services?.observeRead
  useEffect(() => {
    if (!readPage || !observeRead) return
    let active = true, unsubscribe
    Promise.resolve(observeRead({ key: keyFor(JSON.parse(key)), onChange: event => {
      if (active && event?.denied) setState({ key, scope, revision, error: event.denied, value: null, attemptedAt: Date.now() })
      else if (active && event?.invalidated) {
        // A write refresh cannot tear down its own unresolved review. Authority
        // withholding and explicit revalidation still take effect immediately.
        if (deferInvalidation && !event.withhold && !event.recheckAuthority) deferredInvalidation.current = { key, scope }
        else { deferredInvalidation.current = null; if (event.withhold) setState(null); setRetry(value => value + 1) }
      }
      else if (active && event?.retained && ready && !event.retained.value?.scope?.temporaryCover) {
        const family = readFamily(keyFor(JSON.parse(key)))
        const fresh = Date.now() - event.retained.validatedAt < (portalResourcePolicy[family]?.freshFor ?? 0)
        if (!fresh && (portal?.snapshot?.user?.role !== 'owner' || family === 'details')) return
        setState(previous => previous?.key === key && previous.scope === scope ? previous : {
          key, scope, revision, value: { ...event.retained.value, validatedAt: event.retained.validatedAt }, attemptedAt: Date.now(),
        })
      }
    } })).then(dispose => { if (active) unsubscribe = dispose; else dispose?.() }, () => {})
    return () => { active = false; unsubscribe?.() }
  }, [readPage, observeRead, keyFor, key, scope, revision, ready, portal?.snapshot?.user?.role, deferInvalidation])
  useEffect(() => {
    const explicit = manualAttempt.current
    manualAttempt.current = false
    if (!readPage) { settledAttempt.current = null; return }
    if (!ready || (knownOffline && !explicit)) return
    const attempt = JSON.stringify([key, scope, revision, retry, expiredOn])
    if (settledAttempt.current?.key === attempt && settledAttempt.current.readPage === readPage) return
    let current = true
    let unsent = true
    let supersededRetry = false
    let retryTimer
    const query = JSON.parse(key)
    const owner = {}
    const run = () => {
      if (!current || !unsent || document.hidden || navigator.onLine === false) return
      unsent = false
      inFlight.current = owner
      void readPage(query).then(value => { if (current) { settledAttempt.current = { key: attempt, readPage }; setState({ key, scope, revision, value: { ...value, validatedAt: value.validatedAt ?? Date.now() }, attemptedAt: Date.now() }) } }, error => {
        if (current && error.code === 'READ_SUPERSEDED' && !supersededRetry) {
          supersededRetry = true; unsent = true; retryTimer = setTimeout(run, 0); return
        }
        if (current) { settledAttempt.current = { key: attempt, readPage }; setState(previous => ({ key, scope, revision: retainMounted && previous?.value && !error.resourceDenied ? previous.revision : revision, error, attemptedAt: Date.now(), value: !error.resourceDenied && previous?.key === key && previous.scope === scope && (retainMounted || !authoritySensitive || previous.revision === revision) ? previous.value : null })) }
      }).finally(() => { if (inFlight.current === owner) inFlight.current = null })
    }
    const timer = query.query ? setTimeout(run, 250) : null
    if (!timer) run()
    const resumeVisible = () => { if (unsent && !knownOffline && !document.hidden) run() }
    document.addEventListener('visibilitychange', resumeVisible)
    return () => { current = false; document.removeEventListener('visibilitychange', resumeVisible); if (inFlight.current === owner) inFlight.current = null; if (timer) clearTimeout(timer); clearTimeout(retryTimer) }
  }, [key, scope, readPage, revision, retry, authoritySensitive, ready, knownOffline, retainMounted, expiredOn])
  const selected = state?.key === key && state.scope === scope && (retainMounted || !authoritySensitive || state.revision === revision) ? state : null
  // A failed background check may still have a displayable page for this
  // verified reader. Never fall back after a denial or an authority change.
  const current = authoritySensitive && selected?.error && !selected.value && cached && !selected.error.resourceDenied
    ? { ...cached, error: selected.error, attemptedAt: selected.attemptedAt }
    : selected ?? cached
  const connected = !portal?.noConnection && current?.error?.code !== 'NETWORK_ERROR'
  const hasValue = Boolean(current?.value)
  const validatedAt = current?.value?.validatedAt
  const attemptedAt = current?.attemptedAt
  const retryAfter = current?.error ? liveInterval : 30000
  useEffect(() => {
    if (!readPage || !liveInterval || !hasValue || !ready || !connected) return
    const timer = setInterval(() => {
      if (document.hidden || navigator.onLine === false || inFlight.current || Date.now() - validatedAt < liveInterval || Date.now() - attemptedAt < retryAfter) return
      setRetry(value => value + 1)
    }, Math.min(30000, liveInterval))
    return () => clearInterval(timer)
  }, [readPage, liveInterval, hasValue, ready, connected, validatedAt, attemptedAt, retryAfter])
  if (!readPage) return null
  const revalidatePage = async ({ sameView } = {}) => {
    const query = JSON.parse(key)
    let value
    try { value = await readPage({ ...query, revalidate: true }) }
    catch (error) {
      if (error.resourceDenied || [401, 403, 404].includes(error.status)) {
        setState(previous => previous?.key === key && previous.scope === scope ? { key, scope, revision, error } : previous)
      }
      throw error
    }
    const record = value.items[0]
    setState(previous => previous?.key === key && previous.scope === scope &&
      !(previous.value?.items?.[0]?.version > record?.version)
      ? { key, scope, revision, value, attemptedAt: Date.now() } : previous)
    if (value.scope?.authority !== current?.value?.scope?.authority && !sameView?.(current?.value, value)) return null
    return value
  }
  // A successful read can replace the editor's authority. Only the rejection
  // banner may learn that the new view loaded. Never return its data to the old editor.
  const revalidateProfile = async ({ afterRejection = false, sameView } = {}) => {
    const page = await revalidatePage({ sameView: afterRejection ? sameView : undefined })
    if (page === null && afterRejection) return refreshedScope
    return page?.items[0] ?? null
  }
  return { ...current?.value, revalidatePage, revalidateProfile, items: current?.value?.items ?? [], pending: !current?.value, authorityPending: Boolean(retainMounted && current?.value && current.revision !== revision), error: current?.error, requestedPage: page, setPage, retry: () => { manualAttempt.current = true; setRetry(value => value + 1) } }
}
