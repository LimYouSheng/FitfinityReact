const shield = 'M12 2 4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5L12 2Z'
const paths = {
  authenticator: shield + 'M8 12l2.7 2.7L16 9.4',
  authenticatorPending: shield + 'M12 7v5l3 1.8',
  authenticatorAlert: shield + 'M12 7v5m0 3v.1',
  reset: 'M3.5 10a8.5 8.5 0 1 1 .8 6M3.5 4.5V10h5.6',
  erase: 'm3 14 11-11a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3L11 20H7l-4-4a1.4 1.4 0 0 1 0-2ZM8 9l7 7m-5 4h11',
  email: 'M3 5h18v14H3zM3 5l9 7 9-7',
  signOut: 'M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5M8 7l-5 5 5 5M3 12h12',
  play: 'M6 4v16l13-8Z',
  plus: 'M5 12h14M12 5v14',
  bin: 'M3 6h18M9 6V3h6v3M5.5 6l1.1 14a1.2 1.2 0 0 0 1.2 1h8.4a1.2 1.2 0 0 0 1.2-1l1.1-14M10 10v7m4-7v7',
  refresh: 'M20.5 10a8.5 8.5 0 1 0-.8 6M20.5 4.5V10h-5.6', download: 'M12 4v12m-5-5 5 5 5-5M5 20h14', pencil: 'm16 3 5 5L8 21H3v-5L16 3Zm-2 2 5 5', import: 'M12 3v12m-4-4 4 4 4-4M7 10H4v11h16V10h-3', share: 'M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3', close: 'M6 6l12 12M18 6 6 18', back: 'm15 6-6 6 6 6', next: 'm9 6 6 6-6 6', chevron: 'm6 9 6 6 6-6' }

export default function ControlIcon({ name, className = '' }) {
  return <svg className={`control-icon ${className}`} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
