import { useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { PortalData } from './usePortalData.js'
import { readExpired, readFamily } from '../services/portalResourcePolicy.js'

// A recent context can outlive a separately cached record. On a viewing
// return only wake readers whose own display window has elapsed.
export function useViewExpiry(keys, services, localDetail) {
  const viewCheckId = useContext(PortalData)?.viewCheckId
  const last = useRef(viewCheckId)
  const [expiredOn, setExpiredOn] = useState()
  const check = useEffectEvent(() => {
    if (readExpired('details', localDetail?.current) ||
      keys.some(key => readExpired(readFamily(key), services?.peekRead?.({ key })))) setExpiredOn(viewCheckId)
  })
  useEffect(() => {
    if (last.current !== viewCheckId && viewCheckId) check()
    last.current = viewCheckId
  }, [viewCheckId])
  return expiredOn
}

/** Protect mounted values (including an open editor); navigation releases only this owner. */
export default function useReadRetention(keys, localDetail) {
  const services = useContext(PortalData)?.services
  const retain = services?.retainReads
  const identity = JSON.stringify(keys)
  useEffect(() => {
    if (!retain) return
    const owner = Symbol('mounted read values')
    void retain({ owner, keys: JSON.parse(identity) }).catch(() => {})
    return () => { void retain({ owner, keys: [] }).catch(() => {}) }
  }, [identity, retain])
  return useViewExpiry(keys, services, localDetail)
}

// A fast check can start and finish in one render. Compare completed read
// identities instead of relying on a transient disabled state being painted.
export function useRecheckId() {
  const id = useContext(PortalData)?.recheckId
  const [opened] = useState(id)
  return opened !== id ? id : undefined
}

/** The account snapshot checks self-service values. Managed profiles and
 * accounts without a snapshot have their own read for the same return. */
export function useAccountCheck(key, fromSnapshot) {
  // The managed Admin email check has no shared cache. Keep only the time
  // of its last successful read, for as long as this editor is mounted.
  const localDetail = useRef()
  const expiredOn = useReadRetention(key ? [key] : [], key ? undefined : localDetail)
  const portal = useContext(PortalData)
  const snapshot = portal?.snapshot
  const id = useRecheckId()
  const check = fromSnapshot ? undefined : (expiredOn && (!id || expiredOn > id) ? expiredOn : id)
  const [checked, markChecked] = useState()
  const setChecked = useCallback(value => {
    if (!key) localDetail.current = { validatedAt: Date.now() }
    markChecked(value)
  }, [key])
  const pending = fromSnapshot
    ? Boolean(snapshot?.pendingResources?.includes(key) || snapshot?.resources?.[key]?.error)
    : check !== checked
  return { check, pending, setChecked }
}
