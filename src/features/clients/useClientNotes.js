import { useContext, useEffect, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import useReadRetention from '../../hooks/useReadRetention.js'
import { clientReadKey } from '../../services/apiPortalClientReads.js'
import { withClientNotes } from '../../services/apiClientNotes.js'

// Preserve the reviewed profile while editing so background versions cannot erase
// child drafts. A changed identity, assignment or active status retires it immediately.
export default function useClientNotes(client, enabled, clientService, generation, readClientNotes, editing = false) {
  useReadRetention(enabled ? [clientReadKey('notes', client)] : [])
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
  const scope = JSON.stringify([clientId, generation, client.trainerId, client.status, client.people?.map(person => person.id)])
  const holding = editing && result?.scope === scope && Boolean(result.value) && !result.error
  useEffect(() => {
    if (!enabled || holding) return
    let current = true
    const request = readClientNotes ? readClientNotes(JSON.parse(source)) : clientService.getById({ id: clientId })
    request.then(value => {
      if (!value) throw Object.assign(new Error('This client is no longer available. Reload the portal.'), { status: 404 })
      if (current) setResult(previous => editing && previous?.scope === scope && previous.value ? { ...previous, error: null } : { source, scope, generation, value })
    }).catch(error => {
      if (current) setResult(previous => ({ source, scope, generation, error, value: ![401, 403, 404].includes(error.status) && !['SESSION_CHANGED', 'SESSION_EXPIRED', 'forbidden', 'unauthorized', 'not_found'].includes(error.code) && previous?.scope === scope ? previous.value : null }))
    })
    return () => { current = false }
  }, [source, clientId, clientService, enabled, generation, retry, readClientNotes, editing, scope, holding])
  const matched = result?.scope === scope
  const retained = enabled && !matched ? services?.peekRead?.({ key: readKey }) : null
  return { client: enabled ? (matched ? result.value : retained ? withClientNotes(client, retained.value) : null) : client, error: enabled && matched && result.error,
    retry: () => setRetry(value => value + 1) }
}
