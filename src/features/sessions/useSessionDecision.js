import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { changedSessionNotice } from './reviewSession.js'

// Withdraw only the idle prompt. The original draft stays editable and a
// submitted save keeps checking its own receipt.
export default function useSessionDecision(changed, setError) {
  const confirm = useActionConfirmation(Boolean(changed), false, {
    revision: Boolean(changed), message: changed && changedSessionNotice,
  })
  return changed ? () => setError(changedSessionNotice) : confirm
}
