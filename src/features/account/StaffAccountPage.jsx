import { useState } from 'react'
import { useSectionEditGuard } from '../../components/EditGuardProvider.jsx'
import PersonalEmailEditor from './PersonalEmailEditor.jsx'
import { staffRoleLabel } from '../../app/permissions.js'
import ProfileInformation from '../../components/ProfileInformation.jsx'
import Panel from '../../components/Panel.jsx'
import ProfileAvatar from '../../components/ProfileAvatar.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'

export default function StaffAccountPage({ user, adminContact, emailAuth, canCorrectEmail, cachedEmailChange, onSaved }) {
  const [editingEmail, setEditingEmail] = useState(false)
  useSectionEditGuard(editingEmail)
  return <>
    <div className="page-head profile-identity-card">
      <div className="profile-identity-main">
        <ProfileAvatar name={user.name} />
        <div><span className="eyebrow">Profile</span><h1>{user.name}</h1></div>
      </div>
      <div className="profile-card-statuses" aria-label="Admin status">
        <StatusBadge tone={user.status === 'inactive' ? 'neutral' : 'green'}>
          {user.status === 'inactive' ? 'Inactive' : 'Active'}
        </StatusBadge>
      </div>
    </div>
    <Panel className={editingEmail ? 'detail-surface editing-section' : 'detail-surface'}>
      <div className="section-head"><h2>General Information</h2></div>
      <ProfileInformation role={staffRoleLabel(user)} record={{ ...user, ...adminContact }}
        emailEditor={emailAuth && Number.isSafeInteger(user.adminEmailVersion) && user.adminEmailVersion > 0 &&
          <PersonalEmailEditor role="Admin" onEditingChange={setEditingEmail} auth={emailAuth} version={user.adminEmailVersion} currentEmail={user.email}
            canCorrect={canCorrectEmail} cachedChange={cachedEmailChange} onCompleted={onSaved} />}
      />
    </Panel>
  </>
}
