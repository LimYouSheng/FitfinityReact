import StaffAccountPage from '../../src/features/account/StaffAccountPage.jsx'
import OwnerProfilePage from '../../src/features/owner/OwnerProfilePage.jsx'
import AssessmentPdfExchange from '../../src/features/clients/AssessmentPdfExchange.jsx'
import MessagesPage from '../../src/features/messages/MessagesPage.jsx'
import SavingLabel from '../../src/components/SavingLabel.jsx'
import {useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {NotificationProvider,useNotifications} from '../../src/components/NotificationProvider.jsx'
import {ActionConfirmationProvider} from '../../src/components/ActionConfirmationProvider.jsx'
import {EditGuardProvider} from '../../src/components/EditGuardProvider.jsx'
import ConfirmDialog from '../../src/components/ConfirmDialog.jsx'
import PersonalEmailEditor from '../../src/features/account/PersonalEmailEditor.jsx'
import ProfileEmailEditor from '../../src/features/account/ProfileEmailEditor.jsx'
import EmailChangeFields from '../../src/components/EmailChangeFields.jsx'
import ConnectionIndicator from '../../src/components/ConnectionIndicator.jsx'
import AppShell from '../../src/components/AppShell.jsx'
import ResourceReadiness from '../../src/app/ResourceReadiness.js'
import SessionsPage from '../../src/features/sessions/SessionsPage.jsx'
import FailureFeedback from '../../src/components/FailureFeedback.jsx'
import Field from '../../src/components/OnboardingField.jsx'
import ControlIcon from '../../src/components/ControlIcon.jsx'
import SessionOverview from '../../src/features/sessions/SessionOverview.jsx'
import ReassignTrainerDialog from '../../src/features/clients/ReassignTrainerDialog.jsx'
const pdfServices = {
  recoverAssessmentPdfImport: async () => ({ pending: null }),
  exportAssessmentPdfs: () => new Promise(() => {}),
}
const state=new URLSearchParams(location.search).get('state')||'buttons'
document.documentElement.dataset.theme=new URLSearchParams(location.search).get('theme')||'dark'
const noop=()=>{}, hold=()=>new Promise(()=>{})
const requestEmail=async({email})=>({id:'verification',email,state:'pending',signedOut:false})
const auth={pendingEmailChange:async()=>null,pendingTrainerEmailChange:async()=>null,requestOwnerEmailChange:requestEmail,verifyEmailChange:async()=>({id:'verification',email:'alex.lee@example.test',state:'completed',signedOut:false})}
function Review(){const{notify}=useNotifications();const[editing,setEditing]=useState(state!=='trainer-email-view');const[offline,setOffline]=useState(true);
useEffect(()=>{if(state.startsWith('banner-'))notify({tone:state.slice(7),message:state==='banner-error'?'Save not done. Try again.':state==='banner-warning'?'Review the changes before continuing.':state==='banner-info'?'Submitted for Owner approval.':'Changes saved.'})},[notify]);
const booking={id:'s1', trainerId:'t1', date:'2026-12-08',from:'09:00',to:'10:00',sessionNumber:1,status:'planned'}
const [detailsDraft, setDetailsDraft]=useState(booking)
const schedule={editReview:{action:null,cancel(){}},detailsDraft,setDetailsDraft,clock:{date:'2026-12-02',time:'09:00'},timeChanged:detailsDraft.from!==booking.from,trainerChanged:detailsDraft.trainerId!==booking.trainerId,requestValid:detailsDraft.from!==booking.from||detailsDraft.trainerId!==booking.trainerId}
if(state==='verification-message'){
  const user={id:'holder',role:'trainer',email:'original@example.test'}
  const notice={id:'verification',kind:'trainer_email_verification',title:'Email change requested',body:'Your current email stays active until the new address is verified.',recipientUserId:user.id,createdAt:'2026-09-02T09:00:00Z',read:false}
  return <main><MessagesPage user={user} messages={[notice]} timeZone="Asia/Singapore" onMarkRead={noop}/></main>
}
if (state === 'owner-profile' || state === 'admin-profile') {
  const admin = state === 'admin-profile'
  const user = { id: 'profile', name: admin ? 'Jamie Tan' : 'Chau', role: admin ? 'admin' : 'owner', adminEmailVersion: 1,
    email: admin ? 'jamie@example.test' : 'owner@example.test', version: 1, gender: 'Female', birthday: '1991-03-26',
    phone: { countryCode: '+65', number: '81234567' }, status: 'active' }
  return <AppShell user={user} route={admin ? 'my-profile' : 'owner-profile'} messages={[]} canGoBack onBack={noop} onRoute={noop}>
    {admin ? <StaffAccountPage profile user={user} emailAuth={auth} canCorrectEmail onSaved={noop} /> :
      <OwnerProfilePage user={user} cachedProfile={user} today="2026-09-02" emailAuth={auth} canCorrectEmail onSaved={noop} />}
  </AppShell>
}
if(state==='connection'&&new URLSearchParams(location.search).has('shell'))return <AppShell user={{id:'owner',role:'owner',name:'Review Owner'}} route="dashboard" messages={[]} noConnection={offline} canGoBack onBack={noop} onRoute={noop}><h1>Connection review</h1><button className="secondary-button" onClick={()=>setOffline(false)}>Restore</button></AppShell>
return <main style={{maxWidth:960,margin:(state.startsWith('banner-')||state==='write-failure')?'calc(var(--header-height) + var(--notification-height) + 16px) auto 32px':'32px auto',padding:16}}><section className="card"><h2>Component state review</h2><p className="helper">Synthetic review fixture • {state}</p>
{state.startsWith('banner-')&&<><h3>General Information</h3><p>Existing content stays visible beneath the notification.</p><button className="text-action">Edit</button></>}
{state.startsWith('buttons')&&<div className="stack-gap">{['primary-button','secondary-button','danger-button','text-action'].map((cl,i)=><div className="inline-actions" key={cl}><button data-action-size={cl === 'text-action' ? 'edit' : 'form'} className={cl}>{['Save','Cancel','Deactivate','Edit'][i]}</button><button data-action-size={cl === 'text-action' ? 'edit' : 'form'} className={cl} disabled>{['Save','Cancel','Deactivate','Edit'][i]}</button><button data-action-size={cl === 'text-action' ? 'edit' : 'form'} className={cl} disabled><SavingLabel /></button></div>)}<div className="inline-actions"><button className="pencil-button" aria-label="Edit value"><ControlIcon name="pencil"/></button><button className="icon-button" aria-label="Close"><ControlIcon name="close"/></button></div></div>}
{state==='buttons'&&<AssessmentPdfExchange person={{ id:'synthetic', name:'Synthetic Client', version:1 }} services={pdfServices} onEditChange={noop} />}
{state==='fields'&&<div className="stack-gap"><Field label="Client name" required><input value="" onChange={noop}/></Field><Field label="Email" required error="Enter a valid email address."><input value="invalid" onChange={noop}/></Field><Field label="Read-only email"><input value="review@example.test" readOnly/></Field><Field label="Disabled email"><input value="review@example.test" disabled/></Field><Field label="Notes"><textarea placeholder="Enter notes"/></Field></div>}
{state.startsWith('owner-email')&&<div className="info-row profile-email-row"><span>EMAIL</span><PersonalEmailEditor role="Owner" canCorrect auth={auth} currentEmail="owner@example.test" version={1} onCompleted={noop}/></div>}
{state.startsWith('trainer-email')&&<div className="info-row profile-email-row"><span>EMAIL</span><ProfileEmailEditor trainer={{id:'t-review',email:'trainer@example.test',version:1}} auth={auth} onRequest={requestEmail} canCorrect editing={editing} onEdit={()=>setEditing(true)} onClose={()=>setEditing(false)}/></div>}
{state==='email-verified'&&<EmailChangeFields currentEmail="old@example.test" email="verified@example.test" label="Verified email" verified/>}
{state==='connection'&&<><div className="inline-actions"><button className="icon-button" aria-label="Home"><ControlIcon name="home"/></button><ConnectionIndicator offline={offline}/></div><button className="secondary-button" onClick={()=>setOffline(false)} aria-label="Simulate restored connection">Restore</button></>}
{state==='resource-loading'&&<ResourceReadiness value={{calendar:{ready:false}}}><SessionsPage user={{id:'owner',role:'owner'}} sessions={[]} clients={[]} trainers={[]} today="2026-09-02" onOpen={noop}/></ResourceReadiness>}
{state==='read-failure'&&<><h3>Package</h3><FailureFeedback reading error={new Error('Connection unavailable')}/></>}
{state==='write-failure'&&<><h3>General Information</h3><FailureFeedback error={new Error('Save not done. Try again.')}/></>}
{state==='empty'&&<><h3>Past Packages</h3><p className="empty-state">No past packages.</p></>}
{state.startsWith('confirm-')&&<ConfirmDialog open title={state==='confirm-danger'?'Deactivate this record?':'Save changes?'} busyLabel={state==='confirm-busy'?'Saving':null} danger={state==='confirm-danger'} confirmDisabled={state==='confirm-busy'} cancelDisabled={state==='confirm-busy'} onCancel={noop}><p>Review these changes before continuing.</p></ConfirmDialog>}
{['time-change','trainer-change'].includes(state)&&<SessionOverview session={booking} schedule={schedule} activeEditor="details"
  setActiveEditor={noop} setDetailsError={noop} isOwner={false} sessionEditable status={{tone:'neutral',label:'Planned'}}
  client={{name:'Amanda Lim'}} pendingChanges={[]} trainer={{id:'t1',name:'Marcus Tan'}}
  purchased={{name:'Training',total:12,startDate:'2026-12-01',endDate:'2027-02-28'}}
  trainers={[{id:'t1',name:'Marcus Tan'},{id:'t2',name:'Rachel Ong'}]} />}
{state==='reassign-package'&&<ReassignTrainerDialog client={{id:'c1',name:'Amanda Lim',package:{id:'p1',name:'12 sessions'}}} trainers={[]} sessions={[]} onSave={hold} onClose={noop} reviewed={{current:{id:'t1',name:'Marcus Tan'},purchases:[{id:'p1',name:'12 sessions'}],sessions:[],choices:[{id:'t2',name:'Rachel Ong'}],history:[]}}/>}
</section></main>}
createRoot(document.getElementById('root')).render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider><Review/></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
