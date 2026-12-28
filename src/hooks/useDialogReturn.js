import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react'

// The portal owns return reads. Both local dialogs and the confirmation
// layer above the portal must wait for the same read before accepting a tap.
export const TrackConfirmationCheck = createContext(null)
export const ConfirmationChecking = createContext(false)
export const TrackSubmission = createContext(null)

// A completed request and a successful return check are different things.
// Keep a failed check only for a decision that is still on screen.
export function createConfirmationChecks(publish) {
  const reviews = new Set()
  const editors = new Set()
  let current = null, attempt = 0
  const finish = success => {
    if (!current || (!success && reviews.size)) return
    current = null
    publish(false)
  }
  const begin = read => {
    if (read === current) return
    current = read
    // A distinct attempt also rechecks a selected Admin after a failed read.
    publish(++attempt)
  }
  return {
    register(id, kind) {
      // Editing requires fresh data on return. Only an actual decision can
      // hold Confirm after a failed read. Leave must still work offline.
      if (kind === 'editor') {
        editors.add(id)
        return () => { editors.delete(id) }
      }
      reviews.add(id)
      return () => {
        reviews.delete(id)
        if (!reviews.size) finish(true)
      }
    },
    begin,
    offline() { if (reviews.size && !current) begin({}) },
    needsRecheck: () => reviews.size > 0 || editors.size > 0,
    finish,
  }
}

// A pristine editor needs the same return check as a dirty draft, without
// changing when navigation prompts for unsaved input.
function useRegisterReview(active, kind) {
  const checks = useContext(TrackConfirmationCheck)
  useLayoutEffect(() => {
    if (active) return checks?.register(Symbol(), kind)
  }, [checks, active, kind])
}

export function useEditorCheck(active) {
  useRegisterReview(active, 'editor')
}

export function useConfirmationCheck(active) {
  useRegisterReview(active, 'decision')
  return Boolean(useContext(ConfirmationChecking))
}

// A committed write can still be waiting for its authoritative view to render.
export const ConfirmationRefreshing = createContext(false)
export const DialogOrigin = createContext(null)

// A tap in Safari need not focus the button. Remember its section before a
// review request, disabled button or nested dialog can remove the opener.
export function useDialogOrigin() {
  const origin = useRef(null)
  useEffect(() => {
    const remember = event => {
      const target = event.target
      if (!(target instanceof Element) || target.closest('[data-modal-layer],.notification-region')) return
      origin.current = {
        path: location.href,
        row: target.closest('.message-title-row,.assessment-card,.exercise-display-row'),
        section: target.closest('.panel,section,article'),
      }
    }
    const clear = () => { origin.current = null }
    document.addEventListener('click', remember, true)
    document.addEventListener('submit', remember, true)
    window.addEventListener('hashchange', clear)
    return () => {
      document.removeEventListener('click', remember, true)
      document.removeEventListener('submit', remember, true)
      window.removeEventListener('hashchange', clear)
    }
  }, [])
  return origin
}

/** Only a dialog that closes while committing should reposition the page.
 * Cancellation and an error that leaves the dialog open keep their scroll. */
export default function useDialogReturn(elementRef, committing) {
  const origin = useContext(DialogOrigin)
  useLayoutEffect(() => {
    if (!committing || !origin?.current) return
    const source = origin.current
    const layer = elementRef.current
    return () => {
      // Wait for the last scroll lock to restore the document and the banner
      // to contribute its height to the root scroll padding.
      queueMicrotask(() => {
        if (layer?.isConnected || source.path !== location.href ||
          document.body.style.position === 'fixed' || document.querySelector('[data-modal-layer]')) return
        const target = source.row?.isConnected ? source.row : source.section
        if (target?.isConnected && !target.closest('[hidden],[inert]')) {
          target.scrollIntoView?.({ behavior: 'instant', block: 'start', inline: 'nearest' })
        }
      })
    }
  }, [committing, elementRef, origin])
}
