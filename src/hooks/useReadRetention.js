import { useContext, useEffect } from 'react'
import { PortalData } from './usePortalData.js'

/** Protect mounted values (including an open editor); navigation releases only this owner. */
export default function useReadRetention(keys) {
  const retain = useContext(PortalData)?.services?.retainReads
  const identity = JSON.stringify(keys)
  useEffect(() => {
    if (!retain) return
    const owner = Symbol('mounted read values')
    void retain({ owner, keys: JSON.parse(identity) }).catch(() => {})
    return () => { void retain({ owner, keys: [] }).catch(() => {}) }
  }, [identity, retain])
}
