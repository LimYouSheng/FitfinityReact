/** Icon-only buttons supply their accessible name on the button. */
export default function BusyLabel({ children }) {
  const spinner = <span className="saving-spinner" aria-hidden="true" />
  return children ? <span className="saving-label">{children}{spinner}</span> : spinner
}
