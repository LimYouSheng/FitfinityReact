import { profilePhone, staffProfilePhone } from '../app/contact.js'
import { formatDate } from '../utils/date.js'
import LoadingIndicator from './LoadingIndicator.jsx'

export default function ProfileInformation({ record, role, loading, hidden, emailEditor, phone, showPublicProfile = false, children }) {
  const mobile = phone ?? staffProfilePhone(record)
  const field = (label, value, className = 'info-row') => (
    <div className={className}>
      <span>{label}</span>
      <strong>{loading ? <LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /> : value || '—'}</strong>
    </div>
  )

  return <div className="info-list profile-info-grid profile-fields" hidden={hidden}>
    {field('Name', record?.name)}
    {field('Mobile Number', profilePhone(mobile))}
    {emailEditor ? <section className="info-row profile-email-row" aria-label={role + ' login email'}>
      <span>Email</span>
      {emailEditor}
    </section> : field('Email', record?.email, 'info-row profile-email-row')}
    {field('Birthday', formatDate(record?.birthday))}
    {field('Gender', record?.gender)}
    {role && <div className="info-row"><span>Role</span><strong>{role}</strong></div>}
    {role === 'Trainer' && <>
      {field('Trainer type', record.trainerType)}
      {field('Qualifications', record.qualifications)}
      {showPublicProfile && field('Public profile', record.publicProfile)}
    </>}
    {children}
  </div>
}
