import ControlIcon from './ControlIcon.jsx'
import { useId, useRef, useState } from 'react'
import FieldPopover from './FieldPopover.jsx'
import useFieldActivation from '../hooks/useFieldActivation.js'

/** Preserve native form semantics while all pointer/keyboard opening uses the app's compact menu. */
export default function SelectField({ children, onChange, ...props }) {
  const ref = useRef(null)
  const id = useId()
  const keyboardOpened = useRef(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const options = open ? [...(ref.current?.options ?? [])] : []
  const openMenu = event => {
    event.preventDefault()
    if (ref.current?.matches(':disabled')) return
    keyboardOpened.current = event.type !== 'pointerup'
    if (event.type !== 'keydown' && document.activeElement?.matches('input,textarea')) document.activeElement.blur()
    if (keyboardOpened.current) ref.current?.focus({ preventScroll: true })
    const items = [...ref.current.options]
    const selected = ref.current.selectedIndex
    setActive(items[selected] && !items[selected].disabled && !items[selected].hidden
      ? selected : items.findIndex(option => !option.disabled && !option.hidden))
    setOpen(true)
  }
  const activation = useFieldActivation(openMenu)
  const choose = index => {
    const option = ref.current.options[index]
    if (!option || option.disabled || option.hidden) return
    ref.current.value = option.value
    ref.current.dispatchEvent(new Event('change', { bubbles: true }))
    setOpen(false)
    if (keyboardOpened.current) ref.current.focus({ preventScroll: true })
  }
  const keyboard = event => {
    if (event.key === 'Tab') { setOpen(false); return }
    if (event.key === 'Escape') { setOpen(false); return }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
      event.preventDefault()
      if (!open) { openMenu(event); return }
      if (event.key === 'Enter' || event.key === ' ') { choose(active); return }
      const items = [...ref.current.options]
      const direction = event.key === 'ArrowUp' || event.key === 'End' ? -1 : 1
      let next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : active + direction
      while (items[next] && (items[next].disabled || items[next].hidden)) next += direction
      if (items[next]) setActive(next)
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      if (!open) openMenu(event)
      const index = [...ref.current.options].findIndex(option => !option.disabled && !option.hidden && option.text.toLowerCase().startsWith(event.key.toLowerCase()))
      if (index >= 0) setActive(index)
    }
  }
  return <span className="select-field">
    <select {...props} autoComplete="off" ref={ref} onChange={onChange} aria-expanded={open} aria-controls={open ? id : undefined}
      aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
      {...activation} onKeyDown={keyboard}>
      {children}
    </select>
    <span className="select-field-chevron" aria-hidden="true"><ControlIcon name="chevron" /></span>
    {open && <FieldPopover anchorRef={ref} onClose={() => setOpen(false)} role="listbox" id={id} activeOptionId={active >= 0 ? `${id}-${active}` : undefined} aria-label={props['aria-label'] ?? 'Choose an option'}>
      {options.map((option, index) => !option.hidden && <button key={`${index}-${option.value}`} id={`${id}-${index}`} type="button" role="option"
        aria-selected={String(props.value ?? '') === option.value} disabled={option.disabled} tabIndex={-1}
        className={active === index ? 'is-highlighted' : ''}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>{option.text}</button>)}
    </FieldPopover>}
  </span>
}
