import { MOCK_DATABASE_KEY, MOCK_SESSION_KEY } from '../app/demoStorage.js'
import { pageResources } from '../app/portalResources.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { portalServices } from '../services/defaultPortalServices.js'
import { readPendingMfa, rememberPendingMfa } from '../app/pendingMfa.js'
import { businessClock } from '../app/clock.js'
import { PortalData, PORTAL_SESSION_ENDED, PORTAL_NAVIGATION } from '../hooks/usePortalData.js'
import { createAdminCreationState } from '../app/adminOnboarding.js'
import { PORTAL_DRAFT_DISCARDED } from '../hooks/usePortalData.js'
import { PORTAL_ACTION_FAILED, PORTAL_CONNECTION_RESTORED, PORTAL_FAILURE_REPORTED } from './NotificationProvider.jsx'
import { createCreationState } from '../app/creationState.js'

const identityScope = (user, sessionGeneration) => user ? `${user.id}/${user.role}/${sessionGeneration ?? 'demo'}` : null
const dailyLocked = error => ['MFA_SETUP_REQUIRED', 'DAILY_MFA_REQUIRED'].includes(error.code)
const authorityLost = error => ['SESSION_EXPIRED', 'SESSION_RECHECK', 'SESSION_CHANGED', 'forbidden'].includes(error.code) || [401, 403].includes(error.status)

export function PortalDataProvider({ services = portalServices, children }) {
  const [state, setState] = useState({ snapshot: null, error: '', loading: true })
  const [clock, setClock] = useState(() => new Date())
  const generation = useRef(0)
  const connectionLost = useRef(false)
  const readRecoveryNeeded = useRef(false)
  const mounted = useRef(false)
  const publicAuthentication = useRef(false)
  const realAuthentication = useRef(false)
  const adminRecovery = useRef(null)
  const clientRecovery = useRef(null)
  const trainerRecovery = useRef(null)
  const sessionScope = useRef(null)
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
  const retireWorkflows = useCallback(() => { verifiedScope.current = null; drafts.current.clear(); retireAdminCreation(); retireClientCreation(); retireTrainerCreation() }, [retireAdminCreation, retireClientCreation, retireTrainerCreation])
  const resumeSessionChecks = useCallback(() => { publicAuthentication.current = false }, [])
  const invalidateRequests = useCallback(() => { ++generation.current }, [])
  const refresh = useCallback(({ path = location.hash, waitForBackground = false, coalesce = false } = {}) => {
    const required = pageResources(path)
    let pageReady
    const ready = new Promise(resolve => { pageReady = resolve })
    const operation = (async () => {
      // Explicit refresh after authentication re-verifies identity before private UI returns.
      publicAuthentication.current = false
      const request = ++generation.current
      const accept = snapshot => {
        if (mounted.current && request === generation.current) {
          connectionLost.current = false
          realAuthentication.current = snapshot.capabilities?.realAuthentication === true
          const nextScope = identityScope(snapshot.user, snapshot.sessionGeneration)
          const sameScope = nextScope === sessionScope.current
          if (!sameScope) retireWorkflows()
          sessionScope.current = nextScope
          verifiedScope.current = nextScope
          if (snapshot.dailyMfa && snapshot.dailyMfa.state !== 'ready') {
            verifiedScope.current = null
            setState(current => ({ ...current, snapshot: sameScope && current.snapshot?.data ? { ...current.snapshot, dailyMfa: snapshot.dailyMfa, sessionExpiresAt: snapshot.sessionExpiresAt } : snapshot, error: '', errorCode: '', loading: false }))
            pageReady(snapshot)
            return
          }
          if (nextScope || snapshot.authNotice) rememberPendingMfa(null)
          window.dispatchEvent(new Event(PORTAL_CONNECTION_RESTORED))
          const ownerId = snapshot.user?.role === 'owner' ? snapshot.user.id : null
          if (adminRecovery.current?.ownerId !== ownerId) retireAdminCreation()
          if (ownerId && !adminRecovery.current) adminRecovery.current = createAdminCreationState(ownerId)
          const clientOwner = ['owner', 'admin'].includes(snapshot.user?.role) && snapshot.capabilities?.clientCreation ? snapshot.user.id : null
          if (clientRecovery.current?.ownerId !== clientOwner) retireClientCreation()
          if (clientOwner && !clientRecovery.current) clientRecovery.current = createCreationState(clientOwner)
          const trainerOwner = ['owner', 'admin'].includes(snapshot.user?.role) && snapshot.capabilities?.trainerCreation ? snapshot.user.id : null
          if (trainerRecovery.current?.ownerId !== trainerOwner) retireTrainerCreation()
          if (trainerOwner && !trainerRecovery.current) trainerRecovery.current = createCreationState(trainerOwner)
          if (!snapshot.user) window.dispatchEvent(new Event(PORTAL_SESSION_ENDED))
          setState({ snapshot, readPath: path.replace(/^#?\/?/, '') || 'dashboard', adminCreation: adminRecovery.current, clientCreation: clientRecovery.current, trainerCreation: trainerRecovery.current, error: '', errorCode: '', loading: false })
          // Wait for this cycle's page reads, not cached readiness or unrelated notifications.
          if (snapshot.pendingResources && !required.some(name => snapshot.pendingResources.includes(name))) pageReady(snapshot)
        }
      }
      try {
        const route = path.replace(/^#?\/?/, '').split('/')[0]
        const resources = [...new Set([...pageResources(path), 'inbox', ...(!['exercises', 'messages', 'account', 'change-password'].includes(route) ? ['directory'] : [])])]
        const snapshot = await services.load({ resources, onSnapshot: accept, fresh: !coalesce })
        accept(snapshot)
        return snapshot
      } catch (error) {
        if (mounted.current && request === generation.current) {
          if (dailyLocked(error)) {
            verifiedScope.current = null
            setState(current => ({ ...current, snapshot: current.snapshot ? { ...current.snapshot, dailyMfa: { state: error.code === 'MFA_SETUP_REQUIRED' ? 'enroll' : 'locked', nextCheckAt: null } } : null, error: '', errorCode: error.code, loading: false }))
            return
          }
          readRecoveryNeeded.current = true
          if (error.code === 'NETWORK_ERROR') connectionLost.current = true
          const nextScope = error.verifiedIdentity ? identityScope(error.verifiedIdentity, error.verifiedIdentity.sessionGeneration) : sessionScope.current
          const changedIdentity = nextScope !== sessionScope.current
          sessionScope.current = nextScope
          const retirePrivateState = authorityLost(error) || changedIdentity
          if (retirePrivateState) retireWorkflows()
          else if (error.verifiedIdentity) verifiedScope.current = nextScope
          if (error.code === 'SESSION_EXPIRED') window.dispatchEvent(new Event(PORTAL_SESSION_ENDED))
          setState(current => ({ ...current, adminCreation: adminRecovery.current, clientCreation: clientRecovery.current, trainerCreation: trainerRecovery.current, snapshot: error.code === 'SESSION_EXPIRED' && current.snapshot ? { ...current.snapshot, user: null, data: null } : retirePrivateState ? null : current.snapshot, error: error.message || 'Unable to load the portal.', errorCode: error.code, loading: false }))
        }
        throw error
      }
    })()
    // The complete operation retains its error/session handling after the caller can continue.
    return waitForBackground ? operation : Promise.race([ready, operation])
  }, [services, retireAdminCreation, retireClientCreation, retireTrainerCreation, retireWorkflows])
  useEffect(() => {
    mounted.current = true
    let pending
    const beginRefresh = (coalesce = true) => {
      const promise = refresh({ waitForBackground: true, coalesce }).catch(() => {})
      pending = { promise, generation: generation.current }
      void promise.then(() => { if (pending?.promise === promise) pending = null })
    }
    const disconnected = () => {
      if (publicAuthentication.current || !sessionScope.current) return
      // Connectivity loss is newer evidence than any read already in flight.
      invalidateRequests()
      connectionLost.current = true
      setState(current => ({ ...current, error: 'Unable to reach the staff service. Check your connection and retry.', errorCode: 'NETWORK_ERROR', loading: false }))
    }
    const synchronize = () => {
      if (document.hidden || publicAuthentication.current || (!sessionScope.current && readPendingMfa())) return
      if (navigator.onLine === false) { disconnected(); return }
      if (connectionLost.current || (pending && pending.generation === generation.current)) return
      setClock(new Date())
      beginRefresh()
    }
    beginRefresh()
    const navigated = event => {
      if (event.detail.reselect && !connectionLost.current && !readRecoveryNeeded.current) return
      const coalesce = !connectionLost.current && !readRecoveryNeeded.current
      readRecoveryNeeded.current = false
      void refresh({ path: event.detail.path, waitForBackground: true, coalesce }).catch(() => {})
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
      setState(current => ({ ...current, error: event.detail.message, errorCode: event.detail.code, loading: false }))
    }
    const failedRead = event => {
      if (event.detail.reading) readRecoveryNeeded.current = true
      if (event.detail.reading && (event.detail.code === 'NETWORK_ERROR' || navigator.onLine === false)) disconnected()
    }
    window.addEventListener(PORTAL_FAILURE_REPORTED, failedRead)
    const restoredPage = event => { if (event.persisted) synchronize() }
    const discard = () => drafts.current.clear()
    const timer = setInterval(() => {
      if (document.hidden) return
      setClock(new Date())
    }, 30000)
    window.addEventListener(PORTAL_ACTION_FAILED, failedAction)
    window.addEventListener(PORTAL_DRAFT_DISCARDED, discard)
    document.addEventListener('visibilitychange', synchronize)
    window.addEventListener('storage', storageChanged)
    window.addEventListener('focus', synchronize)
    window.addEventListener('offline', disconnected)
    window.addEventListener('pageshow', restoredPage)
    return () => {
      window.removeEventListener(PORTAL_NAVIGATION, navigated)
      mounted.current = false
      invalidateRequests()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', synchronize)
      window.removeEventListener(PORTAL_FAILURE_REPORTED, failedRead)
      window.removeEventListener(PORTAL_ACTION_FAILED, failedAction)
      window.removeEventListener(PORTAL_DRAFT_DISCARDED, discard)
      window.removeEventListener('storage', storageChanged)
      window.removeEventListener('focus', synchronize)
      window.removeEventListener('offline', disconnected)
      window.removeEventListener('pageshow', restoredPage)
    }
  }, [refresh, invalidateRequests])
  const dailyDeadline = state.snapshot?.dailyMfa?.state === 'ready' ? state.snapshot.dailyMfa.checkAtMs : null
  useEffect(() => {
    if (!dailyDeadline) return
    const lock = () => {
      if (Date.now() < dailyDeadline) return
      invalidateRequests()
      verifiedScope.current = null
      setState(current => ({ ...current, snapshot: current.snapshot ? { ...current.snapshot, dailyMfa: { ...current.snapshot.dailyMfa, state: 'locked' } } : null }))
    }
    const timer = setTimeout(lock, Math.max(0, dailyDeadline - Date.now()))
    document.addEventListener('visibilitychange', lock)
    window.addEventListener('focus', lock)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', lock); window.removeEventListener('focus', lock) }
  }, [dailyDeadline, invalidateRequests])
  const sessionExpiresAt = state.snapshot?.sessionExpiresAt
  useEffect(() => {
    if (!sessionExpiresAt) return
    const expire = () => {
      invalidateRequests()
      retireWorkflows()
      sessionScope.current = null
      void services.endLocalSession?.()
      window.dispatchEvent(new Event(PORTAL_SESSION_ENDED))
      setState(current => ({ ...current, snapshot: current.snapshot ? { ...current.snapshot, user: null, data: null, sessionExpiresAt: null, authNotice: 'Your session has ended. Sign in again.' } : null, adminCreation: null, clientCreation: null, trainerCreation: null, error: '', loading: false }))
    }
    const remaining = Date.parse(sessionExpiresAt) - Date.now()
    // Browser timers overflow above ~24.8 days. Re-arm rather than expiring a long session now.
    const timer = setTimeout(() => {
      if (Date.now() >= Date.parse(sessionExpiresAt)) expire()
      else setClock(new Date())
    }, Math.min(2147483647, Math.max(0, remaining)))
    return () => clearTimeout(timer)
  }, [sessionExpiresAt, services, invalidateRequests, retireWorkflows, clock])
  const renderedScope = identityScope(state.snapshot?.user, state.snapshot?.sessionGeneration)
  const renderedGeneration = state.snapshot?.sessionGeneration
  const guardedServices = useMemo(() => {
    const scopedServices = renderedGeneration === undefined ? services : services.forSession?.(renderedGeneration) ?? services
    const signOutSnapshot = () => {
      rememberPendingMfa(null)
      publicAuthentication.current = false
      invalidateRequests()
      sessionScope.current = null
      verifiedScope.current = null
      retireWorkflows()
      // Let the active navigation owner retire its route before private UI unmounts.
      window.dispatchEvent(new Event(PORTAL_SESSION_ENDED))
      setState(current => ({ ...current, adminCreation: null, clientCreation: null, trainerCreation: null, snapshot: current.snapshot ? { ...current.snapshot, user: null, data: null } : null, error: '', errorCode: '', loading: false }))
    }
    const wrap = (operation, clearSession = false, creationType = null, authenticationStep = false) => async (...args) => {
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
      try { const result = await operation(...args); if ((clearSession || result?.signedOut === true) && isCurrent()) signOutSnapshot(); return result }
      catch (error) {
        if (dailyLocked(error) && isCurrent()) {
          invalidateRequests()
          verifiedScope.current = null
          setState(current => ({ ...current, snapshot: current.snapshot ? { ...current.snapshot, dailyMfa: { state: error.code === 'MFA_SETUP_REQUIRED' ? 'enroll' : 'locked', nextCheckAt: null } } : null, loading: false }))
        }
        if (authorityLost(error) && isCurrent()) drafts.current.clear()
        if (error.code === 'SESSION_CHANGED' && isCurrent()) {
          retireWorkflows()
          invalidateRequests()
          setState(current => ({ ...current, adminCreation: null, clientCreation: null, trainerCreation: null, snapshot: null, error: error.message, errorCode: error.code, loading: false }))
          void refresh().catch(() => {})
        } else if (error.code === 'SESSION_EXPIRED' && isCurrent()) {
          signOutSnapshot()
        } else if (creationType && recoveryAtStart === recovery() && authorityLost(error) && isCurrent()) {
          retireWorkflows()
          invalidateRequests()
          setState(current => ({ ...current, adminCreation: null, clientCreation: null, trainerCreation: null, snapshot: null, error: error.message, errorCode: error.code, loading: false }))
        }
        throw error
      }
    }
    return Object.fromEntries(Object.entries(scopedServices).filter(([key]) => key !== 'forSession').map(([key, value]) => [key, key === 'reportService' ? value : typeof value === 'function' ? wrap(value) : Object.fromEntries(Object.entries(value).map(([method, operation]) => [method, wrap(operation, key === 'auth' && method === 'signOut', key === 'staffService' && method === 'createAdmin' ? 'admin' : key === 'clientService' && method === 'create' ? 'client' : key === 'trainerService' && method === 'create' ? 'trainer' : null, key === 'auth' && ['signIn', 'challenge', 'forgotPassword', 'resetPassword'].includes(method))]))]))
  }, [services, renderedScope, renderedGeneration, refresh, invalidateRequests, retireWorkflows])
  // Drafts never leave memory and are inaccessible until this exact login is verified again.
  const draftRecovery = useMemo(() => {
    const current = () => renderedScope && renderedScope === verifiedScope.current
    return {
      get: key => current() ? drafts.current.get(key) : undefined,
      set: (key, value) => { if (current()) drafts.current.set(key, value) },
      remove: key => { if (current()) drafts.current.delete(key) },
    }
  }, [renderedScope])
  const today = state.snapshot?.businessDate ?? businessClock(clock, state.snapshot?.policy.timeZone).date
  return <PortalData.Provider value={{ ...state, noConnection: state.errorCode === 'NETWORK_ERROR', services: guardedServices, refresh, resumeSessionChecks, today, draftRecovery }}>{children}</PortalData.Provider>
}
