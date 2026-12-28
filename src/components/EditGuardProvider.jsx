import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useEditorCheck } from '../hooks/useDialogReturn.js'
import { recordReturnEvent } from '../app/returnDiagnostics.js'
import { PORTAL_DRAFT_DISCARDED } from '../hooks/usePortalData.js'
import { useActionConfirmation } from './ActionConfirmationProvider.jsx'

const EditGuardContext = createContext(null)

export function EditGuardProvider({ children }) {
  const confirmAction = useActionConfirmation()
  const [activeEdit, setActiveEdit] = useState(null)
  const [sectionOpen, setSectionOpen] = useState(false)
  const navigationPending = useRef(null)
  useEditorCheck(sectionOpen || Boolean(activeEdit))

  useEffect(() => {
    if (navigationPending.current && navigationPending.current.edit !== activeEdit) navigationPending.current.controller.abort()
  }, [activeEdit])

  useEffect(() => {
    const warnBeforeUnload = event => {
      if (!activeEdit) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [activeEdit])

  const guardNavigation = useCallback(async (action, prompt) => {
    if (!activeEdit && !prompt) {
      await action()
      return true
    }

    if (navigationPending.current) return false
    const pending = { controller: new AbortController(), edit: activeEdit }
    navigationPending.current = pending

    try {
      const confirmed = await confirmAction({
        title: 'Leave without saving?',
        message: 'Your changes will be lost.',
        cancelLabel: 'Stay',
        confirmLabel: 'Leave',
        danger: true,
        ...prompt,
        signal: pending.controller.signal,
      })
      if (!confirmed) return false

      if (activeEdit) {
        recordReturnEvent('draft-discarded')
        window.dispatchEvent(new Event(PORTAL_DRAFT_DISCARDED))
        setActiveEdit(null)
      }
      await action()
      return true
    } finally {
      if (navigationPending.current === pending) navigationPending.current = null
    }
  }, [activeEdit, confirmAction])

  // The shell isolates an open section immediately. Only changed input
  // participates in Leave, beforeunload and interrupted-draft handling.
  const value = useMemo(() => ({
    activeEdit, setActiveEdit, guardNavigation, setSectionOpen,
    isolateEditor: sectionOpen || Boolean(activeEdit),
  }), [activeEdit, guardNavigation, sectionOpen])

  return <EditGuardContext.Provider value={value}>{children}</EditGuardContext.Provider>
}

// The active page owns one section at a time. Release the background
// before paint on Cancel, save, navigation or loss of the section.
export function useSectionIsolation(open) {
  const setSectionOpen = useContext(EditGuardContext)?.setSectionOpen
  useLayoutEffect(() => {
    if (!open || !setSectionOpen) return
    setSectionOpen(true)
    return () => setSectionOpen(false)
  }, [open, setSectionOpen])
}

export function useSectionEditGuard(open) {
  useSectionIsolation(open)
  return useEditGuard()
}

export function useEditGuard(editing = false) {
  useEditorCheck(editing)
  const context = useContext(EditGuardContext)
  if (!context) throw new Error('useEditGuard must be used inside EditGuardProvider.')
  return context
}
