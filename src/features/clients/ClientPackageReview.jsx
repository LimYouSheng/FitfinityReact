import { useState } from 'react'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import OnboardingReview from '../../components/OnboardingReview.jsx'

// Only the mounted review for this account, client and template can supply
// a placeholder. Validation and submission always use the live form values.
export default function ClientPackageReview({ sections, onEdit }) {
  const [lastReview, setLastReview] = useState(sections)
  if (sections && sections !== lastReview) setLastReview(sections)
  if (!sections && !lastReview) return <LoadingIndicator label="Checking selected package…" />
  return <>
    {!sections && <span role="status" className="loading-status-text">Checking selected package…</span>}
    <OnboardingReview sections={sections ?? lastReview} onEdit={onEdit} />
  </>
}
