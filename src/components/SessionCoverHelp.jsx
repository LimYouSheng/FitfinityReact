import AnchoredHelp from './AnchoredHelp.jsx'

export default function SessionCoverHelp({ profile = false }) {
  return <AnchoredHelp className="cover-help" label="session cover" icon={
    <svg viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" strokeWidth="2.1" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8.5" cy="7" r="3.6"/>
      <path d="M2 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 4.6 3M16 6c5 1.4 6.8 6.7 3.5 11l-2 2m-.2-5 .2 5 5-.3"/>
    </svg>
  }>
    <strong>Session cover</strong>
    <p>{profile
      ? 'You can view this profile until your last cover session ends, is cancelled or is reassigned.'
      : 'A different Trainer is taking this session. The package Trainer can still view it but can’t edit it.'}</p>
  </AnchoredHelp>
}
