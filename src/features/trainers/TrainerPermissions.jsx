import ApprovalSetting from '../../components/ApprovalSetting.jsx'
import { APPROVAL_FIELDS } from '../../app/constants.js'

// Existing API records store four restrictions and one explicit owner grant.
export default function TrainerPermissions({ value, owner, disabled, loading, onChange }) {
  return <>
    <p className="muted">Checked actions need no approval. Unchecked Add Client is disabled.</p>
    <div className="approval-grid">
      {APPROVAL_FIELDS.map(([field, label]) => {
        const grant = field === 'addClient'
        return <ApprovalSetting key={field} label={label} loading={loading}
          checked={grant ? value[field] === true : value[field] === false}
          disabled={disabled || (grant && !owner)}
          onChange={allowed => onChange(field, grant ? allowed : !allowed)} />
      })}
    </div>
  </>
}
