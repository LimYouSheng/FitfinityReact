import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import PersonalEmailEditor from './PersonalEmailEditor.jsx'
import ReturnDiagnostics from '../../components/ReturnDiagnostics.jsx'
import { CHECK_APP_UPDATE } from '../../app/appUpdates.js'
import { managesOperations, staffRoleLabel } from '../../app/permissions.js'
import { phoneText } from '../../app/contact.js'
import { formatDate } from '../../utils/date.js'
import Panel from '../../components/Panel.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'

export default function StaffAccountPage({ user, profile = false, onNavigate, onSignOut, busy, emailAuth, canCorrectEmail, cachedEmailChange, onSaved }) {
  const { activeEdit } = useEditGuard()
  if (profile && user.role === 'admin') return <>
    <div className="page-head profile-identity-card">
      <div className="profile-identity-main">
        <ProfileAvatar name={user.name} />
        <div><span className="eyebrow">Admin</span><h1>{user.name}</h1></div>
      </div>
      <div className="profile-card-statuses" aria-label="Admin status">
        <StatusBadge tone={user.status === 'inactive' ? 'neutral' : 'green'}>
          {user.status === 'inactive' ? 'Inactive' : 'Active'}
        </StatusBadge>
      </div>
    </div>
    <Panel className={activeEdit ? 'detail-surface editing-section' : 'detail-surface'}>
      <div className="section-head"><h2>General Information</h2></div>
      <div className="info-list profile-info-grid">
        {[
          ['Staff name', user.name], ['Mobile Number', typeof user.phone === 'string' ? user.phone : phoneText(user.phone)],
          ['Email', user.email], ['Birthday', formatDate(user.birthday)],
          ['Gender', user.gender], ['Role', staffRoleLabel(user)],
        ].map(([label, value]) => label === 'Email' && emailAuth && Number.isSafeInteger(user.adminEmailVersion) && user.adminEmailVersion > 0
          ? <section key={label} className="info-row profile-email-row" aria-label="Admin login email">
            <span>{label}</span>
            <PersonalEmailEditor role="Admin" auth={emailAuth} version={user.adminEmailVersion} currentEmail={value}
              canCorrect={canCorrectEmail} cachedChange={cachedEmailChange} onCompleted={onSaved} />
          </section>
          : <div className="info-row" key={label}><span>{label}</span><strong>{value || '—'}</strong></div>)}
      </div>
    </Panel>
  </>
  return <Panel className="account-editor-panel">
    <span className="eyebrow">Staff portal</span><h1>Your account</h1>
    <dl className="account-details"><div><dt>Name</dt><dd>{user.name}</dd></div><div><dt>Email</dt><dd>{user.email}</dd></div><div><dt>Role</dt><dd>{staffRoleLabel(user)}</dd></div></dl>
    <div className="inline-actions"><button data-action-size="creation" className="secondary-button" onClick={() => onNavigate('clients')}>View Clients</button>
      {managesOperations(user) && <><button data-action-size="creation" className="secondary-button" onClick={() => onNavigate('trainers')}>View Trainers</button><button data-action-size="creation" className="secondary-button" onClick={() => onNavigate('packages')}>View Packages</button></>}
      <button data-action-size="creation" className="secondary-button" onClick={() => onNavigate('change-password')} aria-label="Change Password">Password</button><button data-action-size="creation" className="secondary-button" onClick={() => window.dispatchEvent(new Event(CHECK_APP_UPDATE))}>Check for updates</button><button data-action-size="creation" className="danger-button" disabled={busy} onClick={onSignOut}>Sign Out</button><ReturnDiagnostics /></div>
  </Panel>
}
