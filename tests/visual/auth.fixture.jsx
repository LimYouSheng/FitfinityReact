import {createRoot} from 'react-dom/client'
import SignInPage from '../../src/features/account/SignInPage.jsx'
import DailyMfaScreen from '../../src/features/account/DailyMfaScreen.jsx'
import ConnectionIndicator from '../../src/components/ConnectionIndicator.jsx'
import {NotificationProvider} from '../../src/components/NotificationProvider.jsx'
import {rememberPendingMfa} from '../../src/app/pendingMfa.js'
const mode=new URLSearchParams(location.search).get('state')||'login'
document.documentElement.dataset.theme=new URLSearchParams(location.search).get('theme') || 'light'
const expiry=new Date(Date.now()+3600000).toISOString()
const challenge={challenge:mode==='enroll'?'MFA_SETUP':mode==='password'?'NEW_PASSWORD_REQUIRED':'SOFTWARE_TOKEN_MFA',session:'synthetic-review-only',username:'review@example.test',expiresAt:expiry}
rememberPendingMfa(mode==='verify'||mode==='password'?challenge:null)
const verifyCode=async({code})=>{
  if(code==='123456') return new Promise(resolve=>{window.completeVerification=()=>resolve({verifiedAt:new Date().toISOString()})})
  throw Object.assign(new Error('The authenticator code is invalid or already used.'),{status:400,code:'INVALID_CODE'})}
const services={verifyDailyMfa:verifyCode,auth:{signOut:async()=>{}}}
if(mode==='enroll') challenge.secretCode='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const signIn=<SignInPage onSignIn={async()=>challenge} onChallenge={verifyCode} onForgotPassword={async()=>({message:'If the account is eligible, a recovery code will be emailed.'})} onResetPassword={async()=>({})}/>
createRoot(document.getElementById('root')).render(<NotificationProvider>{mode==='unlock'?<DailyMfaScreen name="Alex Lee" state="locked" services={services} onUnlocked={()=>new Promise(()=>{})}/>:mode==='offline'?<main className="account-entry"><ConnectionIndicator offline/></main>:signIn}</NotificationProvider>)
