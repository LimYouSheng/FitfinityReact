import { searchText } from '../utils/validation.js'
import { useId, useLayoutEffect, useState } from 'react'

export default function DirectorySearch({ label, title, query, setQuery, suggestions, children }) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const expanded = Boolean(open && query.trim() && suggestions.length)
  const selected = expanded && suggestions[active]
  useLayoutEffect(() => {
    if (selected) document.getElementById(listId + '-' + active)?.scrollIntoView?.({ block: 'nearest' })
  }, [active, listId, selected])
  const close = () => { setOpen(false); setActive(-1) }
  const choose = item => { setQuery(item.name); close() }
  const keyDown = event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Enter' && selected) {
      event.preventDefault()
      choose(selected)
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key) && suggestions.length && query.trim()) {
      event.preventDefault()
      const n = suggestions.length
      const next = event.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1)
      setActive(next)
      setOpen(true)
    }
  }
  return <div className="search-suggest-wrap" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close() }}>
    <input maxLength={label === 'Client' ? 400 : 200} autoComplete="off" aria-label={'Search ' + label.toLowerCase()} aria-autocomplete="list"
      aria-controls={expanded ? listId : undefined} aria-activedescendant={selected ? listId + '-' + active : undefined}
      value={query} onClick={() => setOpen(true)} onKeyDown={keyDown}
      onChange={event => { setQuery(searchText(event.target.value)); setActive(-1); setOpen(true) }}
      placeholder={'Search ' + label.toLowerCase() + 's'} title={title} />
    {expanded && <div id={listId} className="search-suggestions" role="listbox" aria-label={label + ' search suggestions'}>
      {suggestions.map((item, index) => <button key={item.id} id={listId + '-' + index}
        type="button" role="option" tabIndex={-1} aria-selected={index === active}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}>
        <strong>{item.name}</strong><span>{children(item)}</span>
      </button>)}
    </div>}
  </div>
}
