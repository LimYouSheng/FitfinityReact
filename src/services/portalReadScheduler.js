import { ApiError } from './apiClient.js'

/** Bound actual ordinary reads; reserve one slot for foreground work. */
export function createPortalReadScheduler({ limit = 3, speculativeLimit = 2 } = {}) {
  let active = 0, speculative = 0, paused = false
  const queued = []
  const drain = () => {
    while (active < limit) {
      const index = queued.findIndex(job => !job.speculative || (!paused && speculative < speculativeLimit))
      if (index < 0) return
      const [job] = queued.splice(index, 1)
      active++
      if (job.speculative) speculative++
      Promise.resolve().then(() => job.run({ speculative: job.speculative })).then(job.resolve, job.reject).finally(() => {
        active--
        if (job.speculative) speculative--
        drain()
      })
    }
  }
  return {
    run(run, { speculative: background = false, key } = {}) {
      const promise = new Promise((resolve, reject) => {
        const job = { run, resolve, reject, speculative: background, key }
        if (background) queued.push(job)
        else {
          const index = queued.findIndex(item => item.speculative)
          queued.splice(index < 0 ? queued.length : index, 0, job)
        }
      })
      drain()
      return promise
    },
    promote(key) {
      const index = queued.findIndex(job => job.key === key)
      if (index < 0) return
      const [job] = queued.splice(index, 1)
      job.speculative = false
      queued.unshift(job)
      drain()
    },
    pause(value = true) { paused = value; drain() },
    clear() {
      for (const job of queued.splice(0)) job.reject(new ApiError('SESSION_CHANGED', 'Your sign-in changed. Reload before continuing.'))
    },
  }
}
