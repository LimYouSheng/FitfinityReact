import { createContext, useContext } from 'react'

// The topmost decision owns progress. Nested forms remain mounted behind it.
export const ConfirmingWrite = createContext(false)

/** Icon-only buttons supply their accessible name on the button. */
export default function BusyLabel({ children }) {
  if (useContext(ConfirmingWrite)) return children ?? null
  const spinner = <span className="saving-spinner" aria-hidden="true" />
  return children ? <span className="saving-label">{children}{spinner}</span> : spinner
}
