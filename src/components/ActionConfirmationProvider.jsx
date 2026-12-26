import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ConfirmationRefreshing, DialogOrigin, useDialogOrigin } from '../hooks/useDialogReturn.js'
import { ConfirmingWrite } from './BusyLabel.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import { PORTAL_SESSION_ENDED } from '../hooks/usePortalData.js'

const ActionConfirmationContext = createContext(null)

export function ActionConfirmationProvider({ children }) {
  const origin = useDialogOrigin()
  const [request, setRequest] = useState(null)
  const pending = useRef(null)
  const [preparing, setPreparing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [paused, setPaused] = useState(false)

  // A retired caller, replaced request or old abort signal cannot decide a newer action.
  const finish = useCallback((confirmed, expected = pending.current) => {
    if (!expected || pending.current !== expected) return
    pending.current = null
    expected.cleanup?.()
    expected.resolve(confirmed)
    setPreparing(false)
    setPaused(false)
    setBusy(false)
    setRequest(null)
  }, [])
  const accept = expected => {
    if (!expected || pending.current !== expected || expected.running || expected.owner.paused || preparing) return
    if (!expected.options.busyLabel) return finish(true, expected)
    expected.running = true
    setBusy(true)
    expected.resolve(() => finish(true, expected))
  }
  const cancel = useCallback((owner, onlyBeforeSubmit = false) => {
    if (pending.current?.owner === owner && !(onlyBeforeSubmit && pending.current.running)) finish(false)
  }, [finish])
  const syncPause = useCallback(owner => {
    if (pending.current?.owner === owner && !pending.current.running) setPaused(owner.paused)
  }, [])
  const confirm = useCallback((options, owner) => {
    if (pending.current?.running || options.signal?.aborted) return Promise.resolve(false)
    return new Promise((resolve, reject) => {
      finish(false)
      const next = { options, owner, resolve }
      const abort = () => finish(false, next)
      next.cleanup = () => options.signal?.removeEventListener('abort', abort)
      options.signal?.addEventListener('abort', abort, { once: true })
      pending.current = next
      setPaused(owner.paused)
      setRequest(next)
      // Isolate the page immediately. Only the current request may enable Confirm
      // or surface a failed read after Cancel, navigation or session retirement.
      if (options.prepare) {
        setPreparing(true)
        Promise.resolve().then(() => pending.current === next && options.prepare()).then(ready => {
          if (pending.current !== next) return
          if (!ready) finish(false, next)
          else setPreparing(false)
        }, error => {
          if (pending.current !== next) return
          reject(error)
          finish(false, next)
        })
      }
    })
  }, [finish])
  useEffect(() => {
    const endSession = () => finish(false)
    window.addEventListener(PORTAL_SESSION_ENDED, endSession)
    return () => {
      window.removeEventListener(PORTAL_SESSION_ENDED, endSession)
      const previous = pending.current
      pending.current = null
      previous?.cleanup?.()
      previous?.resolve(false)
    }
  }, [finish])
  const actions = useMemo(() => ({ confirm, cancel, syncPause }), [confirm, cancel, syncPause])
  const options = request?.options

  return (
    <DialogOrigin value={origin}><ActionConfirmationContext.Provider value={actions}>
      <ConfirmingWrite value={busy}>{children}</ConfirmingWrite>
      <ConfirmDialog
        open={Boolean(request)}
        title={options?.title ?? 'Confirm action'}
        confirmDescription={options?.description}
        confirmLabel={options?.confirmLabel ?? 'Confirm'}
        cancelLabel={options?.cancelLabel ?? 'Cancel'}
        danger={options?.danger}
        deactivation={options?.deactivation}
        className={options?.className}
        preparingLabel={preparing && 'Checking'}
        busyLabel={busy && options?.busyLabel}
        confirmDisabled={paused}
        cancelDisabled={busy}
        onCancel={() => { if (!request?.running) finish(false, request) }}
        onConfirm={() => accept(request)}
      >
        <p>{options?.message}</p>
        {options?.detail}
      </ConfirmDialog>
    </ActionConfirmationContext.Provider></DialogOrigin>
  )
}

/** Confirmations belong to the screen that requested them, including late callbacks. */
export function useActionConfirmation(reviewKey, paused = false) {
  const actions = useContext(ActionConfirmationContext)
  if (!actions) throw new Error('useActionConfirmation must be used inside ActionConfirmationProvider.')
  const { confirm, cancel, syncPause } = actions
  const refreshing = useContext(ConfirmationRefreshing)
  const [completed, setCompleted] = useState(null)
  useLayoutEffect(() => {
    if (!completed || refreshing) return
    completed.close()
    setCompleted(null)
  }, [completed, refreshing])
  const owner = useRef({}), mounted = useRef(false)
  // A temporary access check keeps this exact prompt cancellable. It must
  // also cover an opening review which finishes while the check is pending.
  useLayoutEffect(() => {
    owner.current.paused = Boolean(paused)
    syncPause(owner.current)
  }, [paused, syncPause])
  // Callers can bind a decision to the exact record and authority shown.
  // A refresh retires an old prompt before paint, never a submitted save.
  const displayed = useRef(reviewKey)
  useLayoutEffect(() => {
    if (!Object.is(displayed.current, reviewKey)) {
      displayed.current = reviewKey
      cancel(owner.current, true)
    }
  }, [cancel, reviewKey])
  useLayoutEffect(() => {
    const identity = owner.current
    mounted.current = true
    return () => { mounted.current = false; cancel(identity) }
  }, [cancel])
  return useCallback(async (options, action) => {
    if (!mounted.current || !Object.is(displayed.current, reviewKey)) return false
    if (!action) return confirm(options, owner.current)
    const decision = options.deactivation
      ? { ...options, busyLabel: 'Deactivating' }
      : { ...options, busyLabel: options.busyLabel || 'Saving', description: options.confirmLabel ?? options.title, confirmLabel: 'Confirm' }
    const close = await confirm(decision, owner.current)
    if (!close || !mounted.current || options.signal?.aborted) return false
    try {
      await action()
      return true
    } finally {
      // Close after React commits the result, including any follow-up detail read.
      if (mounted.current) setCompleted({ close })
    }
  }, [confirm, reviewKey])
}
