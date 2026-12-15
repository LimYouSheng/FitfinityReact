import { DAYS } from '../../app/constants.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'

export default function TrainerAvailabilityGrid({ availability, loading = false }) {
  const hour = time => Number(time.slice(0,2)) + Number(time.slice(3,5))/60
  const hours = DAYS.flatMap(day => (availability?.[day] || []).flatMap(block => block.map(hour)))
  const start = Math.floor(Math.min(6,...hours)/2)*2
  const end = Math.ceil(Math.max(22,...hours)/2)*2
  const position = h => (h-start)*100/(end-start)+'%'
  const ticks = Array.from({length:5},(_,i)=>start+i*(end-start)/4)
  return <div className="week-detail">
    <div className="week-row week-label"><span>Day</span><span className="week-scale">{ticks.map(t=><i key={t} style={{left:position(t)}}>{String(Math.floor(t)).padStart(2,'0')}:{Number.isInteger(t)?'00':'30'}</i>)}</span><span>Hours</span></div>
    {DAYS.map(day=>{
      const blocks=availability?.[day]??[]
      return <div className="week-row" key={day}>
        <strong>{day}</strong>
        <div className="week-scale" aria-hidden="true">{!loading && blocks.map(([from,to],i)=><span key={i} style={{left:position(hour(from)),width:position(hour(to)-hour(from)+start)}} />)}</div>
        <div className="hours">{loading?<LoadingIndicator label={day} />:blocks.length?blocks.map(([from,to],i)=><span key={i}>{from} – {to}</span>):<span className="offday">Unavailable</span>}</div>
      </div>
    })}
  </div>
}
