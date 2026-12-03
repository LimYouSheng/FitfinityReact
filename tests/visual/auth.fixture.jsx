import {createRoot} from 'react-dom/client'
import SignInPage from '../../src/features/account/SignInPage.jsx'
import DailyMfaScreen from '../../src/features/account/DailyMfaScreen.jsx'
import ConnectionIndicator from '../../src/components/ConnectionIndicator.jsx'
import {NotificationProvider} from '../../src/components/NotificationProvider.jsx'
import {rememberPendingMfa} from '../../src/app/pendingMfa.js'
const mode=new URLSearchParams(location.search).get('state')||'login'
document.documentElement.dataset.theme='light'
const expiry=new Date(Date.now()+3600000).toISOString()
const challenge={challenge:mode==='password'?'NEW_PASSWORD_REQUIRED':'SOFTWARE_TOKEN_MFA',session:'synthetic-review-only',username:'review@example.test',expiresAt:expiry}
rememberPendingMfa(mode==='verify'||mode==='password'?challenge:null)
const services={beginDailyMfa:async()=>({secretCode:'A'.repeat(32),expiresAt:expiry}),auth:{signOut:async()=>{}}}
const signIn=<SignInPage onSignIn={async()=>challenge} onChallenge={async()=>({})} onForgotPassword={async()=>({})} onResetPassword={async()=>({})}/>
createRoot(document.getElementById('root')).render(<NotificationProvider>{mode==='enroll'||mode==='unlock'?<DailyMfaScreen state={mode==='enroll'?'enroll':'locked'} services={services}/>:mode==='offline'?<main className="account-entry"><ConnectionIndicator offline/></main>:signIn}</NotificationProvider>)
