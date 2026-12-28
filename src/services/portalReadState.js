import { countReturnCache } from '../app/returnDiagnostics.js'
import { portalResourcePolicy, readFamily, readCollection, readDomain, readSubject, readChildSubject, readMembership, membershipContains, READ_CACHE_BYTES } from './portalResourcePolicy.js'
import { ApiError } from './apiClient.js'

/** Private validated representations, scoped to one login; commands live elsewhere. */
export function createPortalReadState(currentGeneration, { revision: currentRevision, authority: currentAuthority = () => 0, now = Date.now, maxBytes = READ_CACHE_BYTES } = {}) {
  let generation
  let entries = new Map()
  let changes = 0
  let listeners = new Map()
  let leases = new Map()
  let consumers = new Map()
  // Prepared pages share the eviction protection of open views. Only the
  // open views need a fresh read when the user comes back to the app.
  const retainedByView = (name, mountedOnly = false) =>
    [...leases.values()].some(({ keys, mounted }) => (!mountedOnly || mounted) && keys.has(name))
  const scope = expected => {
    if (expected !== currentGeneration()) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
    if (generation !== expected) { generation = expected; entries = new Map(); listeners = new Map(); leases = new Map(); consumers = new Map() }
  }
  const notify = (name, event) => { for (const listener of listeners.get(name) ?? []) listener(event) }
  // Approximate the serialized working set; pinned current views and in-flight reads survive.
  const prune = (reserve = 0) => {
    const rows = [...entries].sort((a, b) => (a[1].usedAt ?? 0) - (b[1].usedAt ?? 0))
    const counts = new Map()
    const pinned = (name, entry) => entry.pending || consumers.has(entry) || retainedByView(name)
    let bytes = 0
    for (const [name, entry] of rows) {
      const collection = readCollection(name)
      if (readFamily(name) !== 'details' || !pinned(name, entry)) counts.set(collection, (counts.get(collection) ?? 0) + 1)
      bytes += entry.bytes ?? 0
    }
    for (const [name, entry] of rows) {
      const family = readFamily(name)
      const collection = readCollection(name)
      if (pinned(name, entry)) continue
      if (bytes + reserve <= maxBytes && counts.get(collection) <= (portalResourcePolicy[family]?.retained ?? 3)) continue
      entries.delete(name); counts.set(collection, counts.get(collection) - 1); bytes -= entry.bytes ?? 0; notify(name)
    }
  }
  return {
    clear() { entries = new Map(); consumers = new Map(); leases = new Map(); for (const name of listeners.keys()) notify(name) },
    retain(owner, names, expected, { mounted = false } = {}) {
      // Cleanup from a retired login must never adopt it or trigger a recheck.
      if (expected !== currentGeneration()) return
      scope(expected)
      if (names.length) leases.set(owner, { keys: new Set(names), mounted })
      else leases.delete(owner)
      prune()
    },
    isMounted(name, expected) { scope(expected); return retainedByView(name, true) },
    value(name, expected) { scope(expected); const entry = entries.get(name); if (entry) entry.usedAt = now(); return entry?.value },
    retained(name, expected) {
      scope(expected)
      const entry = entries.get(name)
      if (entry?.value === undefined || entry.validatedAuthority !== currentAuthority() || !Number.isFinite(entry.validatedAt)) return null
      entry.usedAt = now()
      return { value: entry.value, validatedAt: entry.validatedAt }
    },
    subscribe(name, expected, listener) {
      scope(expected)
      if (!listeners.has(name)) listeners.set(name, new Set())
      const group = listeners.get(name)
      group.add(listener)
      return () => group.delete(listener)
    },
    retireSpeculation(expected, names) {
      if (expected !== currentGeneration()) return
      scope(expected)
      for (const name of names) {
        const entry = entries.get(name)
        if (entry?.pending && entry.speculative && !retainedByView(name)) { entries.delete(name); notify(name) }
      }
    },
    commit(name, expected, revision, value, previousVersion) {
      // Only a validated new write may advance the exact reviewed cached entity.
      // Receipts do not call this path; an absent or newer representation is never seeded.
      if (expected !== currentGeneration() || (currentRevision && revision !== currentRevision())) return false
      scope(expected)
      const previous = entries.get(name)?.value
      if (!previous || previous.id !== value.id || previous.version !== previousVersion || value.version !== previousVersion + 1) return false
      changes++
      entries.set(name, { value, revision, authority: currentAuthority(), validatedAuthority: currentAuthority(), stale: false, validatedAt: now(), usedAt: now(), bytes: JSON.stringify(value).length * 2 })
      notify(name); prune()
      return true
    },
    // A verified partial write can update a retained projection without making
    // the rest of the page fresh or letting an older request reclaim it.
    patch(expected, transform) {
      if (expected !== currentGeneration()) return
      scope(expected)
      for (const [name, entry] of entries) {
        if (!entry.value || !Number.isFinite(entry.validatedAt)) continue
        const value = transform(name, entry.value)
        if (value === entry.value) continue
        changes++
        entries.set(name, { value, validatedAt: entry.validatedAt, validatedAuthority: currentAuthority(), stale: true, usedAt: now(), bytes: JSON.stringify(value).length * 2 })
        notify(name)
      }
      prune()
    },
    remove(name, expected) { scope(expected); changes++; entries.delete(name); notify(name) },
    // Replace the entry identity so even a previously dispatched reply loses ownership.
    invalidate(expected, matches = () => true, { withhold = false, assignment = false, recheck, includeMounted = false } = {}) {
      scope(expected)
      changes++
      for (const [name, entry] of entries) {
        // A handoff can change existing message links without creating a new inbox row.
        const linked = assignment && name.startsWith('details/message/') &&
          entry.value?.items?.some(item => item.relatedLinks?.some(link => ['session', 'client'].includes(link.type)))
        if (!linked && !matches(name, entry.value) && !(includeMounted && retainedByView(name, true))) continue
        const retire = withhold || linked || (assignment && entry.value?.scope?.temporaryCover)
        if (retire) entries.delete(name)
        else {
          // A quiet recheck can keep a mounted list visible for the same reader.
          // It remains stale for reads. Explicit withholding and denial still win.
          const keepList = (includeMounted || assignment) && readMembership(name) && retainedByView(name, true)
          entries.set(name, { value: entry.value, stale: true, validatedAt: entry.validatedAt, bytes: entry.bytes, usedAt: entry.usedAt,
            ...(keepList && { validatedAuthority: entry.validatedAuthority }) })
        }
        // Evict stale cache entries independently of a mounted editor. A new
        // grant check can require a direct read without proving loss of access.
        const authority = recheck?.(name, entry.value) ? { recheckAuthority: true } : retire && { withhold: true }
        notify(name, { invalidated: true, ...authority, ...(assignment && { assignment: true }) })
      }
    },
    states(expected) {
      scope(expected)
      return Object.fromEntries([...entries].map(([name, entry]) => [name, { ready: entry.value !== undefined, loading: Boolean(entry.pending), stale: Boolean(entry.stale), validatedAt: entry.validatedAt, error: entry.error ?? '', errorCode: entry.errorCode ?? '' }]))
    },
    async read(name, expected, revision, fetchValue, changed = () => {}, { maxAge = 0, force = false, speculative = false, bundle = false, supersedePending = false } = {}) {
      scope(expected)
      const consuming = consumers
      let consumed
      const consume = entry => { consumed = entry; consuming.set(entry, (consuming.get(entry) ?? 0) + 1) }
      try {
      const previous = entries.get(name)
      const authority = currentAuthority()
      if (previous) previous.usedAt = now()
      if (!force && previous?.value !== undefined && !previous.stale && previous.revision === revision && (!currentRevision || revision === currentRevision()) && previous.authority === authority && now() - previous.validatedAt < maxAge) { countReturnCache(true); return previous.value }
      const owner = entries
      const accepted = entry => {
        scope(expected)
        if (authority !== currentAuthority() || entries !== owner || entries.get(name) !== entry || entry.stale || (currentRevision && revision !== currentRevision())) throw new ApiError('READ_SUPERSEDED', 'The data changed while it was loading.')
        return entry.value
      }
      if (!supersedePending && previous?.pending && previous.revision === revision && previous.authority === authority) {
        consume(previous)
        if (!speculative) previous.speculative = false
        await previous.pending
        changed()
        return accepted(previous)
      }
      if (speculative) prune(1)
      if (speculative && !retainedByView(name) && [...entries.values()].reduce((sum, entry) => sum + (entry.bytes ?? 0), 0) >= maxBytes) throw new ApiError('READ_DEFERRED', 'The protected cache working set is full.')
      countReturnCache(false)
      const entry = { value: previous?.value, validatedAuthority: previous?.validatedAuthority, validatedAt: previous?.validatedAt, revision, authority, bytes: previous?.bytes, usedAt: now(), speculative, stale: true, error: previous?.error ?? '', errorCode: previous?.errorCode ?? '' }
      consume(entry)
      const current = () => expected === currentGeneration() && entries === owner && entries.get(name) === entry
      const acceptable = () => current() && authority === currentAuthority() && (!currentRevision || revision === currentRevision())
      // A page may carry validated child representations. A superseded page cannot
      // seed them, and newer independent reads keep ownership of their keys.
      const before = bundle ? new Map(entries) : null
      const initialChanges = changes
      let children
      const stage = values => { children = values }
      entry.pending = Promise.resolve().then(() => fetchValue({ speculative: entry.speculative, ...(bundle ? { stage } : {}) })).then(value => {
        if (expected !== currentGeneration()) throw new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.')
        if (!acceptable()) return
        if (children && changes !== initialChanges) throw new ApiError('READ_SUPERSEDED', 'The data changed while it was loading.')
        const validatedAt = now()
        const snapshot = item => ({ value: item, revision, authority, validatedAuthority: authority, validatedAt, usedAt: validatedAt, bytes: JSON.stringify(item)?.length * 2 || 0, stale: false, error: '', errorCode: '' })
        const updates = []
        for (const [key, child] of children ?? []) {
          if (key !== name && before.get(key) === entries.get(key) && !entries.get(key)?.pending) updates.push([key, snapshot(child)])
        }
        Object.assign(entry, snapshot(value))
        for (const [key, next] of updates) entries.set(key, next)
        for (const [key] of updates) notify(key)
      }).catch(error => {
        // The transport retires its generation after accepting a real expiry response.
        if (error.code === 'SESSION_EXPIRED') throw error
        scope(expected)
        if (['DAILY_MFA_REQUIRED', 'SESSION_RECHECK', 'CSRF_REJECTED'].includes(error.code) && authority === currentAuthority()) throw error
        if (authority !== currentAuthority() || !acceptable()) throw new ApiError('READ_SUPERSEDED', 'The data changed while it was loading.')
        if (error.code === 'forbidden' && error.status === 403) {
          error.resourceDenied = true
          for (const candidate of entries.keys()) if (readDomain(candidate) === readDomain(name)) { entries.delete(candidate); notify(candidate, { denied: error, domain: true }) }
        } else if (error.resourceDenied || (error.status === 404 && readChildSubject(name)?.startsWith('clients/'))) {
          const subject = readSubject(name)
          // A denied form or progress read can arrive before a handoff wake.
          // Recheck only its temporary parent. A missing child alone does not
          // prove the Trainer lost access to the whole profile.
          const parent = readChildSubject(name)
          if (parent) for (const [candidate, profile] of entries) {
            if (profile.value?.scope?.temporaryCover && readSubject(candidate) === parent) {
              notify(candidate, { invalidated: true, recheckAuthority: true })
            }
          }
          for (const candidate of entries.keys()) if (candidate === name || (subject && (readSubject(candidate) === subject || readChildSubject(candidate) === subject))) { entries.delete(candidate); notify(candidate, { denied: error }) }
          if (subject) for (const [candidate, membership] of entries) if (readMembership(candidate) === readDomain(name)) {
            const withhold = membershipContains(candidate, membership.value, subject)
            if (!withhold && !membership.pending && readDomain(name) !== 'remuneration') continue
            entries.set(candidate, { ...membership, ...(withhold ? { value: undefined, validatedAt: undefined, bytes: 0 } : {}), stale: true, pending: null })
            notify(candidate, { invalidated: true, withhold })
          }
        }
        else { entry.error = error.message || 'Unable to load this section.'; entry.errorCode = error.code ?? '' }
        throw error
      }).finally(() => {
        if (current()) { entry.pending = null; prune(); changed(); notify(name) }
      })
      entries.set(name, entry)
      changed(); notify(name)
      await entry.pending
      return accepted(entry)
      } finally {
        if (consumed) {
          const remaining = (consuming.get(consumed) ?? 1) - 1
          if (remaining) consuming.set(consumed, remaining)
          else consuming.delete(consumed)
          if (consumers === consuming) prune()
        }
      }
    },
  }
}
