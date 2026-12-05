import { portalViewKey } from './apiPortalViews.js'

/** Prepare session details while retaining them only for the lifetime of their list page. */
export function createSessionPagePreparation({ reads, readDetail, scope, available, onFailure }) {
  const jobs = new Map()
  let active = 0
  const valid = job => jobs.get(job.key) === job && job.scope === scope() && reads.retained(job.key, job.generation)?.value === job.page
  const stop = job => {
    if (jobs.get(job.key) !== job) return
    jobs.delete(job.key)
    job.unsubscribe?.()
    reads.retain(job, [], job.generation)
  }
  const pump = () => {
    for (const job of jobs.values()) if (!valid(job)) stop(job)
    if (!available()) return
    // The HTTP scheduler also reserves its foreground slot for opened records.
    while (active < 2) {
      const job = [...jobs.values()].reverse().find(item => item.pending.length && !item.paused)
      if (!job) return
      const id = job.pending.shift()
      active++
      Promise.resolve().then(() => {
        if (!valid(job)) return
        if (!available()) { job.pending.unshift(id); return }
        return readDetail(id, job.generation)
      }).catch(error => {
        if (error.code === 'SESSION_EXPIRED') { onFailure?.(error, job.generation); stop(job); return }
        if (!valid(job)) return
        if (error.code === 'READ_DEFERRED' || error.code === 'NETWORK_ERROR') {
          job.pending.unshift(id)
          job.paused = true
        } else job.failed.add(id)
        if (error.code !== 'READ_DEFERRED') onFailure?.(error, job.generation)
      }).finally(() => { active--; if (!job.paused) pump() })
    }
  }
  return {
    prepare(key, page, generation) {
      const previous = jobs.get(key)
      if (previous && valid(previous)) {
        previous.pending.push(...previous.failed)
        previous.failed.clear()
        previous.paused = false
        pump()
        return
      }
      if (previous) stop(previous)
      if (reads.retained(key, generation)?.value !== page) return
      const pending = [...new Set(page.items.map(item => item.id))]
      const job = { key, page, generation, scope: scope(), pending, failed: new Set(), paused: false }
      jobs.set(key, job)
      job.unsubscribe = reads.subscribe(key, generation, () => { if (!valid(job)) stop(job) })
      reads.retain(job, pending.map(subject => portalViewKey({ view: 'session', subject })), generation)
      pump()
    },
    resume() { for (const job of jobs.values()) job.paused = false; pump() },
    clear() { for (const job of jobs.values()) stop(job) },
  }
}
