import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {NotificationProvider} from '../../src/components/NotificationProvider.jsx'
import ExerciseVideoDialog from '../../src/features/sessions/ExerciseVideoDialog.jsx'
const state = new URLSearchParams(location.search).get('state') || 'empty'
document.documentElement.dataset.theme = new URLSearchParams(location.search).get('theme') || 'dark'
const hold = () => new Promise(() => {})
const checking = state === 'checking-details'
const stored = ['saved','readonly','loading','unavailable','remove','removing','remove-error','playback-error'].includes(state)
const exercise = {id:'review', name:'Dumbbell Row', weight:'10 kg', reps:8, rounds:4, rest:10, customDetails:[], videoAttached:stored || checking, video: stored ? {expiresAt:'2026-12-17T10:00:00Z'} : null}
function Review() {
 const [open, setOpen] = useState(true)
 const [uncertain, setUncertain] = useState(false)
 const load = async () => {
  if (state === 'loading') return hold()
  if (state === 'unavailable') throw new Error('The saved video could not be loaded.')
  return (await fetch('/tests/fixtures/silent-one-second.webm')).blob()
 }
 const save = async () => {
  if (state === 'saving') return hold()
  if (['uncertain','checking','resumable','resuming'].includes(state)) { setUncertain(true); throw new Error('Save not confirmed. Check the original request.') }
  if (state === 'save-error') throw new Error('Save not done. Your prepared recording is retained.')
 }
 return <><header className="app-header"><span>OneFitfinity</span></header><main style={{padding:24}}><section className="card"><h2>Session exercises</h2><p>Dumbbell Row · 10 kg · 8 reps · 4 rounds</p>{!open && <p role="status">Video saved.</p>}</section></main><ExerciseVideoDialog open={open} loading={checking} sessionId="review" timeZone="Asia/Singapore" exercise={exercise} editable={state !== 'readonly'} uncertain={uncertain} onLoad={load} onSaved={save} onCancel={()=>setOpen(false)} onRecover={state === 'checking' ? hold : async()=>false} onResume={hold} onRemoved={state === 'removing' ? hold : async()=>{if(state === 'remove-error') throw new Error('Removal not confirmed. The saved recording is retained.')}} /></>
}
createRoot(document.getElementById('root')).render(<NotificationProvider><Review/></NotificationProvider>)
