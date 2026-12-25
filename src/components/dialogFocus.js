const FOCUSABLE = 'button,input,select,textarea,a[href],[tabindex]'

function isFocusable(element) {
  if (element.matches(':disabled') || element.tabIndex < 0 || element.closest('[inert],[hidden]')) return false
  for (let parent = element; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

// Opening a long form only needs the first available control.
export function firstFocusable(root) {
  return [...root.querySelectorAll(FOCUSABLE)].find(isFocusable)
}

// Keep keyboard navigation inside the active surface, including a calendar
// launched from a list filter where there is no enclosing modal.
export function cycleDialogFocus(event, roots) {
  const targets = roots.flatMap(root => [...root.querySelectorAll(FOCUSABLE)].filter(isFocusable))
  if (!targets.length) return false
  const current = targets.indexOf(document.activeElement)
  const next = current < 0 ? (event.shiftKey ? targets.length - 1 : 0)
    : (current + (event.shiftKey ? -1 : 1) + targets.length) % targets.length
  event.preventDefault()
  targets[next].focus({ preventScroll: true })
  targets[next].scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  return true
}
