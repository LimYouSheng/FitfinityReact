/** One visual saving state; the decorative spinner does not alter the action name. */
export default function SavingLabel() {
  return <span className="saving-label">Saving<span className="saving-spinner" aria-hidden="true" /></span>
}
