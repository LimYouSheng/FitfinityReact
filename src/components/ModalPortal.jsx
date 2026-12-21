import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import useDialogReturn from '../hooks/useDialogReturn.js'
import usePageScrollLock from '../hooks/usePageScrollLock.js'

const modalLayers = []
const originalInert = new Map()
const FOCUSABLE = 'button,input,select,textarea,a[href],[tabindex]'

// A field can move or disappear between a touch and its compatibility mouse
// events. Only a click that began on the same bare shade may dismiss a dialog.
export function useBackdropDismiss(onDismiss) {
  const pressed = useRef(null)
  if (!onDismiss) return {}
  return {
    onPointerDown(event) {
      pressed.current = event.target === event.currentTarget && event.isPrimary && event.button === 0
        && !event.currentTarget.querySelector('.field-popover') ? event.currentTarget : null
    },
    onPointerCancel() { pressed.current = null },
    onClick(event) {
      const shade = pressed.current
      pressed.current = null
      if (shade === event.currentTarget && event.target === shade) onDismiss()
    },
  }
}

function focusable(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter(element => {
    if (element.disabled || element.tabIndex < 0 || element.closest('[inert],[hidden]')) return false
    for (let parent = element; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      if (style.display === 'none' || style.visibility === 'hidden') return false
    }
    return true
  })
}

function isolateLayers() {
  const top = modalLayers.at(-1)
  const active = top?.element
  for (const child of document.body.children) {
    if (!originalInert.has(child)) originalInert.set(child, child.hasAttribute('inert'))
    if (active && child !== active && (top.exclusive || !child.matches('.notification-region'))) child.setAttribute('inert', '')
    else if (!originalInert.get(child)) child.removeAttribute('inert')
  }
  if (!active) {
    for (const [element, wasInert] of originalInert) {
      if (wasInert) element.setAttribute('inert', '')
      else element.removeAttribute('inert')
    }
    originalInert.clear()
  }
}

// Release focus and remove all private content immediately. Only an empty,
// non-interactive shade survives the close, including after a committed save.
function fadeShade(element) {
  const backdrop = element.querySelector(':scope > .modal-backdrop')
  if (!backdrop?.animate || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return
  const background = getComputedStyle(backdrop).backgroundColor
  queueMicrotask(() => {
    // Strict Mode can reattach the same layer. A replacement dialog owns its own shade.
    if (element.isConnected || modalLayers.length) return
    const shade = document.createElement('div')
    shade.inert = true
    Object.assign(shade.style, { position: 'fixed', inset: '0', zIndex: '999', background, pointerEvents: 'none' })
    document.body.append(shade)
    const animation = shade.animate({ opacity: [1, 0] }, { duration: 140, easing: 'ease-out' })
    const remove = () => shade.remove()
    animation.finished.then(remove, remove)
  })
}

function focusDialog(element) {
  const dialog = element.querySelector('[role="dialog"]') ?? element
  const target = dialog.querySelector('[data-modal-initial-focus]') ?? focusable(dialog)[0]
  if (target) target.focus({ preventScroll: true })
  else {
    dialog.setAttribute('tabindex', '-1')
    dialog.focus({ preventScroll: true })
  }
}

export default function ModalPortal({ children, blocking = false, exclusive = false, committing = false }) {
  const elementRef = useRef(null)
  usePageScrollLock()
  useDialogReturn(elementRef, committing)
  useLayoutEffect(() => {
    // An exclusive device prompt must keep focus even if authentication opens later.
    const priority = exclusive ? 2 : blocking ? 1 : 0
    const layer = { element: elementRef.current, opener: document.activeElement, parent: modalLayers.at(-1), priority, exclusive }
    const blocker = modalLayers.findIndex(item => item.priority > priority)
    if (blocker >= 0) modalLayers.splice(blocker, 0, layer)
    else modalLayers.push(layer)
    isolateLayers()
    if (modalLayers.at(-1) === layer) focusDialog(layer.element)

    const isActive = () => modalLayers.at(-1) === layer
    const allowedRoots = () => exclusive ? [layer.element] : [layer.element, ...document.querySelectorAll('.notification-region')]
    const keepFocus = event => {
      if (isActive() && !allowedRoots().some(root => root.contains(event.target))) focusDialog(layer.element)
    }
    const onKeyDown = event => {
      if (!isActive() || event.key !== 'Tab') return
      const targets = allowedRoots().flatMap(focusable)
      const index = targets.indexOf(document.activeElement)
      event.preventDefault()
      const next = index < 0 ? (event.shiftKey ? targets.length - 1 : 0)
        : (index + (event.shiftKey ? -1 : 1) + targets.length) % targets.length
      if (targets[next]) targets[next].focus({ preventScroll: true })
      else focusDialog(layer.element)
    }
    const observer = new MutationObserver(() => {
      if (!isActive()) return
      isolateLayers()
      if (!allowedRoots().some(root => root.contains(document.activeElement))) focusDialog(layer.element)
    })
    observer.observe(document.body, { childList: true, subtree: true })
    document.addEventListener('focusin', keepFocus)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      observer.disconnect()
      document.removeEventListener('focusin', keepFocus)
      document.removeEventListener('keydown', onKeyDown, true)
      const wasActive = isActive()
      if (wasActive && !blocking && !exclusive) fadeShade(layer.element)
      // Preserve the stack relationship even if a touch click left focus on
      // the body. A removed parent must pass its return target to its child.
      for (const remaining of modalLayers) {
        if (remaining !== layer && (remaining.parent === layer || layer.element.contains(remaining.opener))) {
          remaining.opener = layer.opener
          remaining.parent = layer.parent
        }
      }
      modalLayers.splice(modalLayers.indexOf(layer), 1)
      isolateLayers()
      if (wasActive) {
        const next = modalLayers.at(-1)
        if (layer.opener?.isConnected && !layer.opener.closest('[inert]') && (!next || next.element.contains(layer.opener))) {
          layer.opener.focus({ preventScroll: true })
        } else if (next) focusDialog(next.element)
      }
    }
  }, [blocking, exclusive])
  return createPortal(<div ref={elementRef} data-modal-layer="">{children}</div>, document.body)
}
