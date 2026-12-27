import {Children,useState,useId} from 'react'
import Panel from './Panel.jsx'
import ListHeading, { ListCount } from './ListHeading.jsx'

export default function RecordPanel({ title, icon, as = 'h1', count, unit, pending, action, keepDirectory = false, accessory, filters = [], children }) {
  const [open,setOpen]=useState(false)
  const id=useId()
  const rows=Children.toArray(children)
  const controls=rows.find(r=>r?.props?.className?.match(/^(list-controls|library-filters|content-filters|session-date-filters)/))
  const panel = <Panel className="list-panel record-panel">
    <ListHeading title={title} icon={icon} as={as}>
      {controls && <button aria-label="List filters" aria-describedby={!open && filters.length ? id+'-summary' : undefined} aria-expanded={open} aria-controls={id} type="button" className="filter-toggle" onClick={()=>setOpen(!open)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d="M2 7h4m5 0h11M2 17h11m5 0h4"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/></svg>
        {!open && filters.length>0 && <span id={id+'-summary'}>{filters.length===1 ? filters[0] : filters.length+' filters'}</span>}
      </button>}
      {as === 'h2' && ['Packages','Progress'].includes(title) && count > 0 && !pending
        ? <span className="list-count"><strong>Current</strong></span>
        : <ListCount count={count} unit={unit} pending={pending} />}
    {accessory}</ListHeading>
    {rows.map(row=>row===controls ? <div key={id} id={id} hidden={!open}>{controls}</div> : row)}
  </Panel>
  if (!action && !keepDirectory) return panel
  return <div className="record-directory">
    {action && <div className="record-create">{action}</div>}
    {panel}
  </div>
}
