const paths = { pencil: 'm16 3 5 5L8 21H3v-5L16 3Zm-2 2 5 5', import: 'M12 3v12m-4-4 4 4 4-4M7 10H4v11h16V10h-3', share: 'M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3', close: 'M6 6l12 12M18 6 6 18', back: 'm15 6-6 6 6 6', next: 'm9 6 6 6-6 6', chevron: 'm6 9 6 6 6-6' }

export default function ControlIcon({ name, className = '' }) {
  return <svg className={`control-icon ${className}`} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
