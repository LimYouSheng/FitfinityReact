import ControlIcon from './ControlIcon.jsx'
import { Children, isValidElement, useId, useRef, useState } from 'react'
import FieldPopover from './FieldPopover.jsx'
import useFieldActivation from '../hooks/useFieldActivation.js'

const optionRows = (children, disabled = false) => Children.toArray(children).flatMap(child => {
  if (!isValidElement(child)) return []
  const props = child.props
  if (child.type !== 'option') return optionRows(props.children, disabled || props.disabled)
  const text = Children.toArray(props.children).join('')
  return [{ value: String(props.value ?? text), text, className: props.className, disabled: disabled || props.disabled, hidden: props.hidden }]
})

/** Preserve native form semantics while all pointer/keyboard opening uses the app's compact menu. */
export default function SelectField({ children, onChange, menuControls, onOpen, displayValue, ...props }) {
  const ref = useRef(null)
  const id = useId()
  const keyboardOpened = useRef(false)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const options = open ? optionRows(children) : []
  const highlighted = options[active] && !options[active].disabled && !options[active].hidden ? active : options.findIndex(option => !option.disabled && !option.hidden)
  const openMenu = event => {
    event.preventDefault()
    if (ref.current?.matches(':disabled')) return
    keyboardOpened.current = event.type !== 'pointerup'
    if (event.type !== 'keydown' && document.activeElement?.matches('input,textarea')) document.activeElement.blur()
    // WebKit may leave focus on the calendar's Close button after a touch.
    // Tab must leave the open month/year selector and dismiss its options.
    if (keyboardOpened.current || ref.current?.closest('.date-calendar')) ref.current?.focus({ preventScroll: true })
    const items = [...ref.current.options]
    const selected = ref.current.selectedIndex
    setActive(items[selected] && !items[selected].disabled && !items[selected].hidden
      ? selected : items.findIndex(option => !option.disabled && !option.hidden))
    setOpen(true)
    onOpen?.()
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
    if (event.key === 'Tab') {
      if (open && menuControls && !event.shiftKey) {
        const control = document.getElementById(id)?.parentElement?.querySelector('input,button:not(:disabled)')
        if (control) { event.preventDefault(); control.focus(); return }
      }
      setOpen(false); return
    }
    if (event.key === 'Escape') { setOpen(false); return }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
      event.preventDefault()
      if (!open) { openMenu(event); return }
      if (event.key === 'Enter' || event.key === ' ') { choose(highlighted); return }
      const items = [...ref.current.options]
      const direction = event.key === 'ArrowUp' || event.key === 'End' ? -1 : 1
      let next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : highlighted + direction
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
      aria-activedescendant={open && highlighted >= 0 ? `${id}-${highlighted}` : undefined}
      {...activation} onKeyDown={keyboard}>
      {children}
    </select>
    <span className="select-field-chevron" aria-hidden="true">{displayValue}<ControlIcon name="chevron" /></span>
    {open && <FieldPopover anchorRef={ref} onClose={() => setOpen(false)} role={menuControls ? 'dialog' : 'listbox'} id={menuControls ? undefined : id} activeOptionId={highlighted >= 0 ? `${id}-${highlighted}` : undefined} aria-label={props['aria-label'] ?? 'Choose an option'}
      onClickCapture={event => {
        // A paging button may become disabled as soon as it is pressed.
        // Keep focus inside the picker before that can dismiss the menu.
        if (menuControls && event.target.closest('nav button')) ref.current.focus({ preventScroll: true })
      }}
      onBlur={event => { if (menuControls && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== ref.current) setOpen(false) }}
      onKeyDown={event => {
        if (menuControls && event.target.matches('input') && event.key === 'ArrowDown') {
          event.preventDefault(); setActive(options.findIndex(option => !option.disabled && !option.hidden)); ref.current.focus({ preventScroll: true })
        }
      }}>
      {menuControls}
      <div role={menuControls ? 'listbox' : undefined} id={menuControls ? id : undefined} className="select-field-options" aria-label={menuControls ? props['aria-label'] ?? 'Choose an option' : undefined}>
      {options.map((option, index) => !option.hidden && <button key={`${index}-${option.value}`} id={`${id}-${index}`} type="button" role="option"
        aria-selected={String(props.value ?? '') === option.value} disabled={option.disabled} tabIndex={-1}
        className={[option.className, highlighted === index && 'is-highlighted'].filter(Boolean).join(' ')}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>{option.text}</button>)}
      </div>
    </FieldPopover>}
  </span>
}
