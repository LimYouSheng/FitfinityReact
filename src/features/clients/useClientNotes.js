import { useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import useReadRetention from '../../hooks/useReadRetention.js'
import { clientReadKey } from '../../services/apiPortalClientReads.js'
import { withClientNotes } from '../../services/apiClientNotes.js'

// Preserve the reviewed profile while editing so background versions cannot erase
// child drafts. A changed identity, assignment or active status retires it immediately.
export default function useClientNotes(selected, enabled, clientService, generation, readClientNotes, editing = false, revalidate) {
  const scope = JSON.stringify([selected.id, generation, selected.trainerId, selected.status, selected.temporaryCover === true, selected.people?.map(person => person.id), enabled])
  // An assessment can open before the separate notes request finishes.
  // Keep its directory version even when that request fails or is unavailable.
  const [review, setReview] = useState(null)
  if (editing && review?.scope !== scope) setReview({ scope, client: selected })
  if (!editing && review) setReview(null)
  const client = editing && review?.scope === scope ? review.client : selected
  const refreshProfile = useEffectEvent(() => revalidate?.())
  const recovering = useRef(null)
  const expiredOn = useReadRetention(enabled ? [clientReadKey('notes', client)] : [])
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  const services = useContext(PortalData)?.services
  const observeRead = services?.observeRead
  const readKey = enabled ? clientReadKey('notes', client) : null
  useEffect(() => {
    if (!readKey || !observeRead) return
    let active = true, dispose
    Promise.resolve(observeRead({ key: readKey, onChange: event => {
      if (active && event?.invalidated) setRetry(value => value + 1)
    } })).then(unsubscribe => { if (active) dispose = unsubscribe; else unsubscribe?.() }, () => {})
    return () => { active = false; dispose?.() }
  }, [readKey, observeRead])
  const source = JSON.stringify(client)
  const clientId = client.id
  const holding = editing && result?.scope === scope && Boolean(result.value) && !result.error
  if (!enabled && result) setResult(null)
  useEffect(() => {
    if (!enabled || holding) return
    let current = true
    const read = () => readClientNotes ? readClientNotes(JSON.parse(source)) : clientService.getById({ id: clientId })
    read().catch(error => {
      if (current && error.code === 'READ_SUPERSEDED') return read()
      throw error
    }).catch(async error => {
      if (current && error.code === 'CLIENT_NOTES_CHANGED' && recovering.current !== scope) {
        // A replacement profile starts its own scoped read. Never attach the
        // new notes to this profile or start a refresh loop on a second race.
        recovering.current = scope
        setResult({ source, scope, generation, value: null })
        await refreshProfile()
      }
      throw error
    }).then(value => {
      if (!current) return
      if (!value) throw Object.assign(new Error('This client is no longer available.'), { status: 404 })
      recovering.current = null
      setResult(previous => editing && previous?.scope === scope && previous.value ? { ...previous, error: null } : { source, scope, generation, value })
    }).catch(error => {
      if (current) setResult(previous => ({ source, scope, generation, error, value: ![401, 403, 404].includes(error.status) && !['SESSION_CHANGED', 'SESSION_EXPIRED', 'forbidden', 'unauthorized', 'not_found', 'CLIENT_NOTES_CHANGED'].includes(error.code) && previous?.scope === scope ? previous.value : null }))
    })
    return () => { current = false }
  }, [source, clientId, clientService, enabled, generation, retry, readClientNotes, editing, scope, holding, expiredOn])
  const matched = result?.scope === scope
  const retained = enabled && !matched ? services?.peekRead?.({ key: readKey }) : null
  const profile = matched ? result.value : retained ? withClientNotes(client, retained.value) : null
  return { directory: client, client: enabled ? profile : client, error: enabled && matched && result.error,
    retry: () => { recovering.current = null; setRetry(value => value + 1) } }
}
