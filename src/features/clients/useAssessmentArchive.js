import { useCallback, useEffect, useRef } from 'react'
import { formArchive, formFiles } from '../../utils/formPdfFiles.js'

/** One audited export per mounted assessment revision. Only an explicit tap may retry. */
export default function useAssessmentArchive({ person, services, shared, owner, enabled, idle }) {
  const toolbar = useRef(null)
  const local = useRef(null)
  const preparation = shared ?? local
  // The workspace owns shared preparations even while a profile refresh
  // temporarily replaces its toolbar with loading controls.
  const ownsPreparation = owner || !shared
  const scope = JSON.stringify([person.id, person.version])
  const discard = useCallback(() => {
    preparation.current = { scope }
  }, [preparation, scope])
  const prepare = useCallback(() => {
    const previous = preparation.current?.scope === scope ? preparation.current : null
    if (previous?.task) return previous.task
    // Reuse the manifest key after an interrupted export.
    const requestId = previous?.requestId ?? crypto.randomUUID()
    const task = services.exportAssessmentPdfs({ personId: person.id, version: person.version, requestId })
      .then(async encoded => {
        if (preparation.current?.task !== task) return null
        const files = formFiles(encoded)
        const archive = await formArchive(files)
        return preparation.current?.task === task ? { files, archive } : null
      })
    preparation.current = { scope, requestId, task }
    task.catch(() => { if (preparation.current?.task === task) preparation.current = { scope, requestId } })
    return task
  }, [person.id, person.version, services, preparation, scope])

  useEffect(() => {
    if (!ownsPreparation) return
    if (!enabled) preparation.current = null
    if (!shared) return () => { preparation.current = null }
  }, [enabled, ownsPreparation, preparation, scope, shared])
  useEffect(() => {
    if (!enabled || !idle || preparation.current || !globalThis.IntersectionObserver) return
    let visible = false
    let active = true
    let timer
    const eligible = () => active && visible && !preparation.current && !document.hidden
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
  }, [enabled, idle, prepare, preparation])
  return { toolbar, prepare, discard }
}
