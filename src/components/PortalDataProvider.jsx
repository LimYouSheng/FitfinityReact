import { TrackConfirmationCheck } from '../hooks/useDialogReturn.js'
import useStartupReconnect from '../hooks/useStartupReconnect.js'
import { deniedTrainerAction, withholdTrainerAccess } from '../services/trainerAccess.js'
import { recordReturnEvent } from '../app/returnDiagnostics.js'
import { portalResourcePolicy } from '../services/portalResourcePolicy.js'
import { PORTAL_READ_FAILED } from '../services/portalReadEvents.js'
import { MOCK_DATABASE_KEY, MOCK_SESSION_KEY } from '../app/demoStorage.js'
import { pageResources } from '../app/portalResources.js'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { portalServices } from '../services/defaultPortalServices.js'
import { readPendingMfa, rememberPendingMfa } from '../app/pendingMfa.js'
import { businessClock } from '../app/clock.js'
import { PortalData, PORTAL_SESSION_ENDED, PORTAL_NAVIGATION } from '../hooks/usePortalData.js'
import { createAdminCreationState } from '../app/adminOnboarding.js'
import { canEditTrainerRates } from '../app/permissions.js'
import { trainerCreationForRates } from '../app/trainerOnboarding.js'
import { PORTAL_DRAFT_DISCARDED } from '../hooks/usePortalData.js'
import { useAccessNotice, PORTAL_ACTION_FAILED, PORTAL_CONNECTION_RESTORED, PORTAL_FAILURE_REPORTED } from './NotificationProvider.jsx'
import { createCreationState } from '../app/creationState.js'

function expiredSession(snapshot, authNotice = 'Your session has expired. Please sign in again.') {
  return snapshot ? { ...snapshot, user: null, data: null, sessionExpiresAt: null, authNotice } : null
}

const identityScope = (user, sessionGeneration) => user ? `${user.id}/${user.role}/${sessionGeneration ?? 'demo'}` : null
const dailyLocked = error => (error.code === 'DAILY_MFA_REQUIRED')
const authorityLost = error => !error.resourceDenied && (['SESSION_EXPIRED', 'SESSION_RECHECK', 'SESSION_CHANGED', 'forbidden'].includes(error.code) || [401, 403].includes(error.status))

export function PortalDataProvider({ services = portalServices, children }) {
  const [state, setState] = useState({ snapshot: null, error: '', loading: true })
  const [clock, setClock] = useState(() => new Date())
  const generation = useRef(0)
  const requiredRead = useRef(null)
  const trackCheck = useContext(TrackConfirmationCheck)
  const readOwner = useRef({})
  const nextVisibleRead = useRef(0)
  const lastPassiveAttempt = useRef(0)
  const cachingEnabled = useRef(false)
  const connectionLost = useRef(false)
  const readRecoveryNeeded = useRef(false)
  const mounted = useRef(false)
  const publicAuthentication = useRef(false)
  const realAuthentication = useRef(false)
  const adminRecovery = useRef(null)
  const clientRecovery = useRef(null)
  const trainerRecovery = useRef(null)
  const sessionScope = useRef(null)
  // A daily MFA challenge establishes identity before any private data can be prepared.
  const restorePending = useRef(null)
  const drafts = useRef(new Map())
  const verifiedScope = useRef(null)
  const retireAdminCreation = useCallback(() => {
    adminRecovery.current?.retire()
    adminRecovery.current = null
  }, [])
  const retireClientCreation = useCallback(() => {
    clientRecovery.current?.retire()
    clientRecovery.current = null
  }, [])
  const retireTrainerCreation = useCallback(() => {
    trainerRecovery.current?.retire()
    trainerRecovery.current = null
  }, [])
  const retireWorkflows = useCallback(() => { trackCheck?.finish(true); verifiedScope.current = null; drafts.current.clear(); retireAdminCreation(); retireClientCreation(); retireTrainerCreation() }, [retireAdminCreation, retireClientCreation, retireTrainerCreation, trackCheck])
  const resumeSessionChecks = useCallback(() => { publicAuthentication.current = false }, [])
  const invalidateRequests = useCallback(() => { ++generation.current }, [])
  const applyAuthenticationFailure = useCallback((error, scope) => {
    if (!mounted.current || scope !== sessionScope.current || !["DAILY_MFA_REQUIRED", "SESSION_CHANGED", "CSRF_REJECTED", "SESSION_EXPIRED", "SESSION_RECHECK"].includes(error.code)) return null
    recordReturnEvent('authentication-state-rejected')
    invalidateRequests()
    void services.setReadActivity?.({ ready: false })
    verifiedScope.current = null
    if (dailyLocked(error)) {
      trackCheck?.finish(true)
      setState(current => ({ ...current, snapshot: current.snapshot ? { ...current.snapshot, dailyMfa: { state: 'locked', nextCheckAt: null } } : null, error: '', errorCode: error.code, loading: false }))
      return 'locked'
    }
    retireWorkflows()
    if (['SESSION_CHANGED', 'CSRF_REJECTED'].includes(error.code)) {
      setState(current => ({ ...current, adminCreation: null, clientCreation: null, trainerCreation: null, snapshot: null, error: error.message, errorCode: error.code, loading: false }))
      return 'recheck'
    }
    rememberPendingMfa(null)
    publicAuthentication.current = false
    sessionScope.current = null
    window.dispatchEvent(new Event(PORTAL_SESSION_ENDED))
    setState(current => ({ ...current, adminCreation: null, clientCreation: null, trainerCreation: null, snapshot: expiredSession(current.snapshot, error.code === 'SESSION_RECHECK' ? error.message : undefined), error: '', errorCode: '', loading: false }))
    return 'ended'
  }, [invalidateRequests, retireWorkflows, services, trackCheck])
  const refresh = useCallback(function refresh({ path = location.hash, calendar = history.state?.fitfinityPageState?.calendar, calendarOwner = history.state?.fitfinityUserId, waitForBackground = false, coalesce = false, passive = false, recheckGrants = false, recheckBinding = true, returning = false } = {}) {
    const startedAt = performance.now()
    recordReturnEvent(passive ? 'background-read-start' : 'portal-read-start')
    const required = pageResources(path)
    let pageReady, owner
    const ready = new Promise(resolve => { pageReady = value => { if (requiredRead.current === owner) requiredRead.current = null; resolve(value) } })
    const operation = (async () => {
      // Explicit refresh after authentication re-verifies identity before private UI returns.
      publicAuthentication.current = false
      const request = ++generation.current
      owner = { generation: request }
      requiredRead.current = owner
      if (verifiedScope.current && (recheckGrants === 'return' || recheckGrants === 'signal')) trackCheck?.begin(owner)
      // A bounded route may read its details independently. Only gate this
      // cycle's selected page resources, never a cached error from another route.
      let selected
      const accept = snapshot => {
        if (mounted.current && request === generation.current) {
          connectionLost.current = false
          void services.setReadActivity?.({ visible: !document.hidden, connected: true, ready: !snapshot.dailyMfa || snapshot.dailyMfa.state === 'ready' })
          cachingEnabled.current = snapshot.capabilities?.readCaching === true
          const validationTimes = ['calendar', 'summary'].map(name => snapshot.resources?.[name]?.validatedAt).filter(Number.isFinite)
          if (validationTimes.length) nextVisibleRead.current = Math.min(...validationTimes) + portalResourcePolicy.calendar.freshFor
          else if (!nextVisibleRead.current || passive) nextVisibleRead.current = Date.now() + portalResourcePolicy.calendar.freshFor
          realAuthentication.current = snapshot.capabilities?.realAuthentication === true
          const nextScope = identityScope(snapshot.user, snapshot.sessionGeneration)
          const sameScope = nextScope === sessionScope.current
          if (!sameScope) retireWorkflows()
          sessionScope.current = nextScope
          verifiedScope.current = nextScope
          if (snapshot.dailyMfa && snapshot.dailyMfa.state !== 'ready') {
            trackCheck?.finish(true)
            verifiedScope.current = null
            setState(current => ({ ...current, snapshot: sameScope && current.snapshot?.data ? { ...current.snapshot, dailyMfa: snapshot.dailyMfa, sessionExpiresAt: snapshot.sessionExpiresAt } : snapshot, error: '', errorCode: '', loading: false }))
            pageReady(snapshot)
            return
          }
          if (snapshot.user && snapshot.data) restorePending.current = false
          if (nextScope || snapshot.authNotice) rememberPendingMfa(null)
          window.dispatchEvent(new Event(PORTAL_CONNECTION_RESTORED))
          const ownerId = snapshot.user?.role === 'owner' ? snapshot.user.id : null
          if (adminRecovery.current?.ownerId !== ownerId) retireAdminCreation()
          if (ownerId && !adminRecovery.current) adminRecovery.current = createAdminCreationState(ownerId)
          const clientOwner = ['owner', 'admin', 'trainer'].includes(snapshot.user?.role) && snapshot.capabilities?.clientCreation ? snapshot.user.id : null
          if (clientRecovery.current?.ownerId !== clientOwner) retireClientCreation()
          if (clientOwner && !clientRecovery.current) clientRecovery.current = createCreationState(clientOwner)
          const trainerOwner = ['owner', 'admin'].includes(snapshot.user?.role) && snapshot.capabilities?.trainerCreation ? snapshot.user.id : null
          if (trainerRecovery.current?.ownerId !== trainerOwner) retireTrainerCreation()
          if (trainerOwner && !trainerRecovery.current) trainerRecovery.current = createCreationState(trainerOwner)
          if (trainerOwner && !canEditTrainerRates(snapshot.user)) {
            const current = trainerRecovery.current.getSnapshot().form
            const form = trainerCreationForRates(current, false)
            if (form !== current) trainerRecovery.current.update({ form })
          }
          if (!snapshot.user) window.dispatchEvent(new Event(PORTAL_SESSION_ENDED))
          // Detail editors outside the page loaders need one check per accepted
          // return or live update, regardless of how many snapshots it publishes.
          setState(current => ({ recheckId: sameScope ? (recheckGrants ? request : current.recheckId) : undefined,
            viewCheckId: sameScope ? (returning && !recheckGrants ? request : current.viewCheckId) : undefined,
            inboxCount: sameScope ? current.inboxCount : undefined, snapshot, readPath: path.replace(/^#?\/?/, '') || 'dashboard', adminCreation: adminRecovery.current, clientCreation: clientRecovery.current, trainerCreation: trainerRecovery.current, error: '', errorCode: '', loading: false }))
          // Wait for this cycle's page reads, not cached readiness or unrelated notifications.
          if (snapshot.pendingResources) selected ??= required.filter(name => snapshot.pendingResources.includes(name))
          if (!required.some(name => snapshot.pendingResources?.includes(name))) {
            const failed = (selected ?? required).some(name => snapshot.resources?.[name]?.error || snapshot.resources?.[name]?.ready === false)
            trackCheck?.finish(Boolean(snapshot.user && snapshot.data && !failed))
            if (snapshot.pendingResources) pageReady(snapshot)
          }
        }
      }
      try {
        const route = path.replace(/^#?\/?/, '').split('/')[0]
        const resources = passive ? pageResources(path) : [...new Set([...pageResources(path), 'inbox', ...(!['exercises', 'messages', 'account', 'change-password'].includes(route) ? ['directory'] : [])])]
        // WebKit can recreate a suspended installed app as a new navigation at
        // its last route. The new document has no in-memory prepared views.
        restorePending.current ??= history.state?.fitfinityUpdate === true ||
          navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true ||
          ['reload', 'back_forward'].includes(performance.getEntriesByType?.('navigation')?.[0]?.type)
        // The update marker protects one reload. Retain preparation in memory through MFA.
        if (history.state?.fitfinityUpdate === true) {
          const state = { ...history.state }
          delete state.fitfinityUpdate
          try { history.replaceState(state, '', location.href) }
          catch { /* Restricted history must not prevent sign-in. */ }
        }
        const restoring = !passive && restorePending.current
        const snapshot = await services.load({ ...(recheckGrants ? { recheckGrants } : {}), prepareInitial: restoring || !route || route === 'dashboard', owner: readOwner.current, resources, path: path.replace(/^#?\/?/, '') || 'dashboard', calendar, calendarOwner, passive, onSnapshot: accept, fresh: !coalesce })
        accept(snapshot)
        return snapshot
      } catch (error) {
        if (error.code === 'READ_SUPERSEDED') return
        if (mounted.current && request === generation.current) {
          if (dailyLocked(error)) { applyAuthenticationFailure(error, sessionScope.current); return }
          // A current cookie may have changed after /me. Verify once, never loop or replay a write.
          if (recheckBinding && ['CSRF_REJECTED', 'SESSION_CHANGED'].includes(error.code)) {
            applyAuthenticationFailure(error, sessionScope.current)
            return refresh({ path, calendar, calendarOwner, waitForBackground: true, recheckBinding: false })
          }
          readRecoveryNeeded.current = true
          if (error.code === 'NETWORK_ERROR') { connectionLost.current = true; void services.setReadActivity?.({ connected: false }) }
          const nextScope = error.verifiedIdentity ? identityScope(error.verifiedIdentity, error.verifiedIdentity.sessionGeneration) : sessionScope.current
          const changedIdentity = nextScope !== sessionScope.current
          sessionScope.current = nextScope
          const retirePrivateState = authorityLost(error) || changedIdentity
          if (retirePrivateState) retireWorkflows()
          else if (error.verifiedIdentity) verifiedScope.current = nextScope
          if (error.code === 'SESSION_EXPIRED') window.dispatchEvent(new Event(PORTAL_SESSION_ENDED))
          setState(current => ({ ...current, adminCreation: adminRecovery.current, clientCreation: clientRecovery.current, trainerCreation: trainerRecovery.current, snapshot: error.code === 'SESSION_EXPIRED' ? expiredSession(current.snapshot) : retirePrivateState ? null : current.snapshot, error: error.message || 'Unable to load the portal.', errorCode: error.code, loading: false }))
        }
        throw error
      }
    })().finally(() => {
      recordReturnEvent('portal-read-settled', performance.now() - startedAt)
      if (requiredRead.current === owner) {
        requiredRead.current = null
        trackCheck?.finish(false)
      }
    })
    // The complete operation retains its error/session handling after the caller can continue.
    owner.result = waitForBackground ? operation : Promise.race([ready, operation])
    return owner.result
  }, [services, retireAdminCreation, retireClientCreation, retireTrainerCreation, retireWorkflows, applyAuthenticationFailure, trackCheck])
  // A viewing-only return can reuse fresh data. A user decision or a
  // reconnect requires a current record, even if the cache is recent.
  useEffect(() => {
    const needsCurrentRecord = () => trackCheck?.needsRecheck() || connectionLost.current
    mounted.current = true
    const owner = {}
    readOwner.current = owner
    void services.setReadActivity?.({ owner, active: true })
    let lastResumeAt = -Infinity
    let lastResumeType
    let wasHidden = document.hidden
    const beginRefresh = (coalesce = true) => refresh({
      waitForBackground: false, coalesce, returning: !coalesce,
      recheckGrants: !coalesce && verifiedScope.current && needsCurrentRecord() ? 'return' : false,
    }).catch(() => {})
    const disconnected = () => {
      if (publicAuthentication.current || !sessionScope.current) return
      // Connectivity loss is newer evidence than any read already in flight.
      invalidateRequests()
      connectionLost.current = true
      readRecoveryNeeded.current = true
      void services.setReadActivity?.({ connected: false })
      setState(current => ({ ...current, error: 'We couldn’t reach the staff service.', errorCode: 'NETWORK_ERROR', loading: false }))
    }
    const synchronize = event => {
      void services.setReadActivity?.({ visible: !document.hidden })
      if (document.hidden) {
        wasHidden = true
        lastResumeAt = -Infinity
        return
      }
      if (publicAuthentication.current || (!sessionScope.current && readPendingMfa())) return
      if (navigator.onLine === false) {
        if (verifiedScope.current) trackCheck?.offline()
        disconnected()
        return
      }
      // Initial connection recovery belongs to useStartupReconnect. An open
      // workspace needs its own current read, even without a confirmation.
      if (connectionLost.current && !verifiedScope.current) return
      // A read from before the app was hidden cannot verify changes while away.
      // The focus event immediately after a return can join the new check.
      const needsFreshRead = wasHidden && verifiedScope.current
      wasHidden = false
      if (!needsFreshRead && requiredRead.current?.generation === generation.current) {
        if (verifiedScope.current && needsCurrentRecord()) trackCheck?.begin(requiredRead.current)
        return
      }
      if (event?.type === 'focus' && lastResumeType === 'visibilitychange' && performance.now() - lastResumeAt < 250) return
      lastResumeAt = performance.now()
      lastResumeType = event?.type
      setClock(new Date())
      if (connectionLost.current) void services.setReadActivity?.({ connected: true })
      beginRefresh(false)
    }
    // A detail read can fail after the general return check finished.
    // A connection event still belongs to the open review in that case.
    const reconnected = event => { if (needsCurrentRecord()) synchronize(event) }
    beginRefresh()
    // Reconnection can finish before a different tab changes the login.
    // Only the first navigation consumes the outstanding identity check.
    const navigated = event => {
      if (event.detail.reselect && !connectionLost.current && !readRecoveryNeeded.current) return
      const coalesce = !connectionLost.current && !readRecoveryNeeded.current
      readRecoveryNeeded.current = false
      void refresh({ path: event.detail.path, calendar: event.detail.calendar, waitForBackground: true, coalesce }).catch(() => {})
    }
    window.addEventListener(PORTAL_NAVIGATION, navigated)
    const storageChanged = event => {
      if (!realAuthentication.current && (event.key === null || event.key === MOCK_SESSION_KEY || event.key === MOCK_DATABASE_KEY)) synchronize()
    }
    const failedAction = event => {
      if (event.detail?.code !== 'NETWORK_ERROR') return
      // A read begun before this failure cannot announce a newer connection recovery.
      invalidateRequests()
      connectionLost.current = true
      readRecoveryNeeded.current = true
      void services.setReadActivity?.({ connected: false })
      setState(current => ({ ...current, error: event.detail.message, errorCode: event.detail.code, loading: false }))
    }
    const failedRead = event => {
      if (event.detail.reading) readRecoveryNeeded.current = true
      if (event.detail.reading && (event.detail.code === 'NETWORK_ERROR' || navigator.onLine === false)) disconnected()
    }
    const failedBackgroundRead = event => {
      if (event.detail.scope === sessionScope.current && event.detail.error.code === 'NETWORK_ERROR') { disconnected(); return }
      if (applyAuthenticationFailure(event.detail.error, event.detail.scope) === 'recheck') void refresh().catch(() => {})
    }
    window.addEventListener(PORTAL_READ_FAILED, failedBackgroundRead)
    window.addEventListener(PORTAL_FAILURE_REPORTED, failedRead)
    const restoredPage = event => { if (event.persisted) synchronize() }
    const discard = () => drafts.current.clear()
    const timer = setInterval(() => {
      if (document.hidden) return
      setClock(new Date())
      const home = /^#?\/?dashboard(?:\/|$)/.test(location.hash || 'dashboard')
      if (home && cachingEnabled.current && verifiedScope.current && !publicAuthentication.current && !connectionLost.current && navigator.onLine !== false && !(requiredRead.current && requiredRead.current.generation === generation.current) && Date.now() >= nextVisibleRead.current && Date.now() - lastPassiveAttempt.current >= 30000) {
        lastPassiveAttempt.current = Date.now()
        const promise = refresh({ passive: true, waitForBackground: false, coalesce: true }).catch(() => {})
        void promise
      }
    }, 30000)
    window.addEventListener(PORTAL_ACTION_FAILED, failedAction)
    window.addEventListener(PORTAL_DRAFT_DISCARDED, discard)
    document.addEventListener('visibilitychange', synchronize)
    window.addEventListener('storage', storageChanged)
    window.addEventListener('focus', synchronize)
    window.addEventListener('offline', disconnected)
    window.addEventListener('online', reconnected)
    window.addEventListener('pageshow', restoredPage)
    return () => {
      window.removeEventListener(PORTAL_NAVIGATION, navigated)
      mounted.current = false
      void services.setReadActivity?.({ owner, active: false })
      invalidateRequests()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', synchronize)
      window.removeEventListener(PORTAL_READ_FAILED, failedBackgroundRead)
      window.removeEventListener(PORTAL_FAILURE_REPORTED, failedRead)
      window.removeEventListener(PORTAL_ACTION_FAILED, failedAction)
      window.removeEventListener(PORTAL_DRAFT_DISCARDED, discard)
      window.removeEventListener('storage', storageChanged)
      window.removeEventListener('focus', synchronize)
      window.removeEventListener('offline', disconnected)
      window.removeEventListener('online', reconnected)
      trackCheck?.finish(true)
      window.removeEventListener('pageshow', restoredPage)
    }
  }, [refresh, invalidateRequests, services, applyAuthenticationFailure, trackCheck])
  useStartupReconnect(!state.snapshot && state.errorCode === 'NETWORK_ERROR', refresh)
  const dailyDeadline = state.snapshot?.dailyMfa?.state === 'ready' ? state.snapshot.dailyMfa.checkAtMs : null
  useEffect(() => {
    if (!dailyDeadline) return
    const lock = () => {
      if (Date.now() < dailyDeadline) return
      trackCheck?.finish(true)
      invalidateRequests()
      verifiedScope.current = null
      void services.setReadActivity?.({ ready: false })
      setState(current => ({ ...current, snapshot: current.snapshot ? { ...current.snapshot, dailyMfa: { ...current.snapshot.dailyMfa, state: 'locked' } } : null }))
    }
    const timer = setTimeout(lock, Math.max(0, dailyDeadline - Date.now()))
    document.addEventListener('visibilitychange', lock)
    window.addEventListener('focus', lock)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', lock); window.removeEventListener('focus', lock) }
  }, [dailyDeadline, invalidateRequests, services, trackCheck])
  const sessionExpiresAt = state.snapshot?.sessionExpiresAt
  useEffect(() => {
    if (!sessionExpiresAt) return
    const expire = () => {
      recordReturnEvent('session-deadline')
      invalidateRequests()
      retireWorkflows()
      sessionScope.current = null
      void services.endLocalSession?.()
      window.dispatchEvent(new Event(PORTAL_SESSION_ENDED))
      setState(current => ({ ...current, snapshot: expiredSession(current.snapshot), adminCreation: null, clientCreation: null, trainerCreation: null, error: '', loading: false }))
    }
    const remaining = Date.parse(sessionExpiresAt) - Date.now()
    // Browser timers overflow above ~24.8 days. Re-arm rather than expiring a long session now.
    const timer = setTimeout(() => {
      if (Date.now() >= Date.parse(sessionExpiresAt)) expire()
      else setClock(new Date())
    }, Math.min(2147483647, Math.max(0, remaining)))
    return () => clearTimeout(timer)
  }, [sessionExpiresAt, services, invalidateRequests, retireWorkflows, clock])
  const notifyAccess = useAccessNotice()
  const checkingGrants = useRef(null)
  const trainerSession = state.snapshot?.user?.role === 'trainer'
  const renderedScope = identityScope(state.snapshot?.user, state.snapshot?.sessionGeneration)
  const renderedGeneration = state.snapshot?.sessionGeneration
  const guardedServices = useMemo(() => {
    const scopedServices = renderedGeneration === undefined ? services : services.forSession?.(renderedGeneration) ?? services
    const signOutSnapshot = authNotice => {
      rememberPendingMfa(null)
      publicAuthentication.current = false
      invalidateRequests()
      sessionScope.current = null
      verifiedScope.current = null
      retireWorkflows()
      // Let the active navigation owner retire its route before private UI unmounts.
      window.dispatchEvent(new Event(PORTAL_SESSION_ENDED))
      setState(current => ({ ...current, adminCreation: null, clientCreation: null, trainerCreation: null, snapshot: expiredSession(current.snapshot, authNotice), error: '', errorCode: '', loading: false }))
    }
    const wrap = (operation, clearSession = false, creationType = null, authenticationStep = false, readName = null) => async (...args) => {
      if (authenticationStep) {
        // Retire both late successes and errors before the adapter advances its session
        // generation. Focus/storage refreshes must not dismantle an MFA/recovery form.
        publicAuthentication.current = true
        invalidateRequests()
        retireWorkflows()
      }
      const recovery = () => creationType === 'client' ? clientRecovery.current : creationType === 'trainer' ? trainerRecovery.current : adminRecovery.current
      const recoveryAtStart = recovery()
      const scopeAtStart = renderedScope
      const isCurrent = () => mounted.current && scopeAtStart === sessionScope.current
      if (readName === 'observeRead' && args[0]) {
        const input = args[0]
        args = [{ ...input, onChange: event => {
          if (event?.denied && event.domain && isCurrent() && /^(inbox|details\/message)\//.test(input.key)) setState(current => ({ ...current, inboxCount: undefined, snapshot: current.snapshot ? { ...current.snapshot, homeSummary: undefined } : null }))
          input.onChange(event)
        } }, ...args.slice(1)]
      }
      try {
        const result = await operation(...args)
        if (readName === 'readInboxPage' && isCurrent() && Number.isSafeInteger(result?.unread) && Number.isFinite(result.validatedAt)) {
          setState(current => current.inboxCount?.scope === scopeAtStart && (current.inboxCount.observedAt ?? current.inboxCount.validatedAt) > (result.observedAt ?? result.validatedAt) ? current : { ...current, inboxCount: { scope: scopeAtStart, unread: result.unread, observedAt: result.observedAt, validatedAt: result.validatedAt } })
        }
        if ((clearSession || result?.signedOut === true) && isCurrent()) {
          const message = readName === 'auth.changePassword' ? 'Password changed. Please sign in again.'
            : result?.state === 'completed' && /\.(verify|reconcile)EmailChange$/.test(readName) ? 'Email updated. Sign in with your new email.' : null
          recordReturnEvent(clearSession ? 'sign-out' : 'account-change-sign-out')
          signOutSnapshot(message ? { tone: 'success', message } : null)
        }
        return result
      }
      catch (error) {
        if (error.code === 'STALE_DEMO_RECORD' && isCurrent()) {
          await refresh({ waitForBackground: true }).catch(() => null)
          throw error
        }
        const handled = isCurrent() && applyAuthenticationFailure(error, scopeAtStart)
        if (handled === 'recheck') void refresh().catch(() => {})
        const denied = trainerSession && isCurrent() && deniedTrainerAction(readName, error, args[0])
        if (denied) {
          notifyAccess?.({ tone: 'error', message: error.message })
          if (denied === 'client') retireClientCreation()
          setState(current => current.snapshot ? { ...current, clientCreation: clientRecovery.current,
            snapshot: withholdTrainerAccess(current.snapshot, denied) } : current)
          if (checkingGrants.current?.scope !== scopeAtStart) {
            const check = { scope: scopeAtStart }
            checkingGrants.current = check
            void refresh({ recheckGrants: true, passive: true, waitForBackground: true }).catch(() => {}).finally(() => {
              if (checkingGrants.current === check) checkingGrants.current = null
            })
          }
          throw error
        }
        if (!handled && authorityLost(error) && isCurrent()) drafts.current.clear()
        if (!handled && creationType && recoveryAtStart === recovery() && authorityLost(error) && isCurrent()) {
          retireWorkflows()
          invalidateRequests()
          setState(current => ({ ...current, adminCreation: null, clientCreation: null, trainerCreation: null, snapshot: null, error: error.message, errorCode: error.code, loading: false }))
        }
        throw error
      }
    }
    return Object.fromEntries(Object.entries(scopedServices).filter(([key]) => key !== 'forSession').map(([key, value]) => [key, ['peekRead', 'peekRecovery'].includes(key) ? (...args) => renderedScope && renderedScope === sessionScope.current ? value(...args) : null : key === 'reportService' ? value : typeof value === 'function' ? wrap(value, false, null, false, key) : Object.fromEntries(Object.entries(value).map(([method, operation]) => [method, wrap(operation, key === 'auth' && method === 'signOut', key === 'staffService' && method === 'createAdmin' ? 'admin' : key === 'clientService' && method === 'create' ? 'client' : key === 'trainerService' && method === 'create' ? 'trainer' : null, key === 'auth' && ['signIn', 'challenge', 'forgotPassword', 'resetPassword'].includes(method), key + '.' + method)]))]))
  }, [services, renderedScope, renderedGeneration, refresh, invalidateRequests, retireWorkflows, applyAuthenticationFailure, trainerSession, retireClientCreation, notifyAccess])
  // Drafts never leave memory and are inaccessible until this exact login is verified again.
  const draftRecovery = useMemo(() => {
    const current = () => renderedScope && renderedScope === verifiedScope.current
    return {
      get: key => current() ? drafts.current.get(key) : undefined,
      set: (key, value) => { if (current()) drafts.current.set(key, value) },
      remove: key => { if (current()) drafts.current.delete(key) },
    }
  }, [renderedScope])
  const { serverAt, businessDate, directoryReceivedAt, policy } = state.snapshot ?? {}
  const elapsed = Math.max(0, clock.getTime() - directoryReceivedAt)
  const serverMs = Date.parse(serverAt) + elapsed
  const current = businessClock(Number.isFinite(serverMs) ? new Date(serverMs) : clock, policy?.timeZone)
  const today = Number.isFinite(serverMs) ? current.date : businessDate ?? current.date
  // The visible clock normally ticks every 30 seconds. Wake an open review
  // exactly at the business-day boundary without another network request.
  useEffect(() => {
    if (current.time !== '23:59') return
    const now = Number.isFinite(serverMs) ? serverMs : clock.getTime()
    const remaining = 60000 - now % 60000 - Math.max(0, Date.now() - Math.max(clock.getTime(), directoryReceivedAt ?? 0))
    const timer = setTimeout(() => setClock(new Date()), Math.max(0, remaining))
    return () => clearTimeout(timer)
  }, [clock, current.time, directoryReceivedAt, serverMs])
  const refreshedDay = useRef(null)
  useEffect(() => {
    // Keep the loaded week visible until the new range arrives. Reuse the
    // normal passive refresh and its visibility, account and in-flight guards.
    if (!Number.isFinite(serverMs) || !businessDate || businessDate === today ||
        businessClock(new Date(serverAt), policy?.timeZone).date !== businessDate ||
        !/^#?\/?dashboard\/?$/.test(location.hash || 'dashboard') || document.hidden ||
        !cachingEnabled.current || !verifiedScope.current || publicAuthentication.current ||
        connectionLost.current || navigator.onLine === false || requiredRead.current) return
    const key = verifiedScope.current + '/' + today
    if (refreshedDay.current === key) return
    refreshedDay.current = key
    lastPassiveAttempt.current = Date.now()
    void refresh({ passive: true, waitForBackground: false, coalesce: true }).catch(() => {})
  }, [today, serverMs, businessDate, policy?.timeZone, refresh, serverAt])
  const hasNewerInboxCount = state.inboxCount?.scope === renderedScope && (state.inboxCount.observedAt ?? state.inboxCount.validatedAt) >= (state.snapshot?.homeSummary?.observedAt ?? state.snapshot?.resources?.summary?.validatedAt ?? 0)
  const snapshot = state.snapshot ? { ...state.snapshot, unreadCount: hasNewerInboxCount ? state.inboxCount.unread : state.snapshot.homeSummary?.unread } : state.snapshot
  return <PortalData.Provider value={{ ...state, snapshot, noConnection: state.errorCode === 'NETWORK_ERROR', services: guardedServices, refresh, resumeSessionChecks, today, draftRecovery }}>{children}</PortalData.Provider>
}
