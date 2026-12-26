import { useEffect, useState } from 'react'

const INLINE_PROFILE_NAV = '(min-width: 700px)'

function inlineMatches() {
  return typeof window !== 'undefined' && window.matchMedia(INLINE_PROFILE_NAV).matches
}

export default function ProfileNavigation({ items, activeKey, onSelect, loading = false, children }) {
  const [inline, setInline] = useState(inlineMatches)
  const [open, setOpen] = useState(inlineMatches)
  const activeLabel = items.find(([key]) => key === activeKey)?.[1] ?? 'Profile Menu'

  useEffect(() => {
    const media = window.matchMedia(INLINE_PROFILE_NAV)
    const sync = event => {
      setInline(event.matches)
      setOpen(event.matches)
    }

    setInline(media.matches)
    setOpen(media.matches)
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  return (
    <details
      className="profile-menu"
      open={inline || open}
      onClick={event => {
        if (!inline && event.target === event.currentTarget) setOpen(false)
      }}
    >
      <summary onClick={event => {
        // Keep one owner for open state; the native toggle event is asynchronous
        // and can arrive after a fast outside click has already closed the menu.
        event.preventDefault()
        if (!inline) setOpen(current => !current)
      }}>{activeLabel}</summary>

      <div
        className="profile-tabs"
        onClick={event => {
          if (!inline && event.target.closest('button')) setOpen(false)
        }}
      >
        {items.map(([key, label, className = '']) => (
          <button
            key={key}
            className={['profile-link',activeKey === key ? 'active' : '', className].filter(Boolean).join(' ')}
            aria-current={activeKey === key ? 'true' : undefined}
            type="button"
            onClick={() => onSelect(key)}
          >
            {label}
          </button>
        ))}

        {/* Only the saved status determines whether Deactivate or Reactivate applies. */}
        {!loading && children}
      </div>
    </details>
  )
}
