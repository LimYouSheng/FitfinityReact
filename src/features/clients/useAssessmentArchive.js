import { useCallback, useEffect, useRef } from 'react'
import { formArchive, formFiles } from '../../utils/formPdfFiles.js'

/** One audited export per mounted assessment revision. Only an explicit tap may retry. */
export default function useAssessmentArchive({ person, services, enabled, idle }) {
  const toolbar = useRef(null)
  const pending = useRef(null)
  const attempted = useRef(false)
  const discard = useCallback(() => {
    attempted.current = true
    pending.current = null
  }, [])
  const prepare = useCallback(() => {
    if (pending.current) return pending.current
    attempted.current = true
    const task = services.exportAssessmentPdfs({ personId: person.id, version: person.version })
      .then(async encoded => {
        if (pending.current !== task) return null
        const files = formFiles(encoded)
        const archive = await formArchive(files)
        return pending.current === task ? { files, archive } : null
      })
    pending.current = task
    task.catch(() => { if (pending.current === task) pending.current = null })
    return task
  }, [person.id, person.version, services])

  useEffect(() => {
    if (!enabled) pending.current = null
    return () => { pending.current = null }
  }, [enabled])
  useEffect(() => {
    if (!enabled || !idle || attempted.current || !globalThis.IntersectionObserver) return
    let visible = false
    let active = true
    let timer
    const eligible = () => active && visible && !attempted.current && !document.hidden
      && !toolbar.current?.closest('[inert]') && navigator.onLine !== false
    const warm = () => {
      // Scrolling past a toolbar or switching clients briefly should not create audit records.
      clearTimeout(timer)
      if (eligible()) timer = setTimeout(() => { if (eligible()) void prepare() }, 500)
    }
    const observer = new IntersectionObserver(entries => {
      visible = entries.at(-1)?.isIntersecting
      warm()
    })
    observer.observe(toolbar.current)
    document.addEventListener('visibilitychange', warm)
    window.addEventListener('online', warm)
    return () => {
      active = false
      clearTimeout(timer)
      observer.disconnect()
      document.removeEventListener('visibilitychange', warm)
      window.removeEventListener('online', warm)
    }
  }, [enabled, idle, prepare])
  return { toolbar, prepare, discard }
}
