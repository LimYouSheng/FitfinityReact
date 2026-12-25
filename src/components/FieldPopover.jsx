import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cycleDialogFocus } from './dialogFocus.js'
import { createPortal } from 'react-dom'

/** One anchored, scrollable surface for field menus; stays inside its existing modal layer. */
export default function FieldPopover({ anchorRef, onClose, width, fitContent = false, children, activeOptionId, initialFocus, ...props }) {
  const ref = useRef(null)
  const scrolledOption = useRef(null)
  const [position, setPosition] = useState({ visibility: 'hidden' })
  useLayoutEffect(() => {
    const place = () => {
      const anchor = anchorRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const viewport = window.visualViewport
      const viewportTop = viewport?.offsetTop ?? 0
      // Page menus stay in their edit owner, beneath the sticky header's layer.
      // Reserve that occupied space; modal menus already live above the shell.
      const pageField = anchor.closest('.content') && !anchor.closest('.modal-backdrop, [data-modal-layer]')
      const header = pageField ? anchor.closest('.portal-main')?.querySelector(':scope > .topbar') : null
      const top = Math.max(viewportTop, header?.getBoundingClientRect().bottom ?? viewportTop)
      const left = viewport?.offsetLeft ?? 0
      const height = viewport?.height ?? window.innerHeight
      const availableWidth = viewport?.width ?? window.innerWidth
      const menuWidth = Math.min(width ?? Math.max(rect.width, 180), availableWidth - 24)
      const bottom = viewportTop + height - 12
      const minimumTop = Math.min(top + 12, bottom)
      const below = Math.max(0, bottom - rect.bottom - 5)
      const above = Math.max(0, rect.top - minimumTop - 5)
      const upwards = below < 240 && above > below
      const maxHeight = Math.max(0, fitContent
        ? bottom - minimumTop
        : Math.min(360, height * .6, bottom - minimumTop, upwards ? above : below))
      const menuTop = upwards ? rect.top - 5 - Math.min(ref.current?.scrollHeight || maxHeight, maxHeight) : rect.bottom + 5
      setPosition({ width: menuWidth, maxHeight,
        left: Math.max(left + 12, Math.min(rect.left, left + availableWidth - menuWidth - 12)),
        top: Math.max(minimumTop, Math.min(menuTop, bottom - Math.min(ref.current?.scrollHeight || maxHeight, maxHeight))) })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    window.visualViewport?.addEventListener('resize', place)
    window.visualViewport?.addEventListener('scroll', place)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      window.visualViewport?.removeEventListener('resize', place)
      window.visualViewport?.removeEventListener('scroll', place)
    }
  }, [anchorRef, width, fitContent])
  const visible = position.visibility !== 'hidden'
  useLayoutEffect(() => {
    if (!visible || !initialFocus) return
    const selected = ref.current.querySelector(initialFocus + '[aria-pressed="true"]')
    const target = selected ?? ref.current.querySelector(initialFocus) ?? ref.current.querySelector('.date-calendar-actions button:last-child')
    target?.focus({ preventScroll: true })
  }, [visible, initialFocus])
  useLayoutEffect(() => {
    if (!activeOptionId || position.visibility === 'hidden' || scrolledOption.current === activeOptionId) return
    const menu = ref.current
    const option = document.getElementById(activeOptionId)
    if (!menu || !option) return
    scrolledOption.current = activeOptionId
    const bounds = menu.getBoundingClientRect(), item = option.getBoundingClientRect()
    if (item.top < bounds.top) menu.scrollTop -= bounds.top - item.top
    else if (item.bottom > bounds.bottom) menu.scrollTop += item.bottom - bounds.bottom
  }, [activeOptionId, position])
  useEffect(() => {
    const outside = event => {
      if (!anchorRef.current?.contains(event.target) && !ref.current?.contains(event.target)) onClose()
    }
    const keyboard = event => {
      if (event.key === 'Tab' && !event.defaultPrevented && ref.current?.matches('.date-calendar') && ref.current.contains(event.target)) {
        cycleDialogFocus(event, [ref.current])
        return
      }
      if ([...document.querySelectorAll('.field-popover')].at(-1) !== ref.current) return
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); anchorRef.current?.focus({ preventScroll: true }) }
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', keyboard, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', keyboard, true)
    }
  }, [anchorRef, onClose])
  // Keep choices inside their edit/confirmation owner so its click guard permits them.
  // Nested month/year menus also remain inside their calendar's outside-click boundary.
  const host = anchorRef.current?.closest('.field-popover, .editing-section, .modal-backdrop, [data-modal-layer]') ?? document.getElementById('root') ?? document.body
  return createPortal(<div {...props} ref={ref} className={`field-popover ${props.className ?? ''}`} style={position}>{children}</div>, host)
}
