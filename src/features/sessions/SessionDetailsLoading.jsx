import LoadingIndicator from '../../components/LoadingIndicator.jsx'

export default function SessionDetailsLoading({ label = 'Loading session…' }) {
  return <LoadingIndicator label={label} sections={[
      { title: 'Session Overview', fields: ['Client', 'Trainer', 'Date & Time', 'Package Details'] },
      { title: 'Exercise Plan', fields: ['Exercises'] },
      { title: 'Session Outcome', fields: ['Duration', 'Trainer comments'] },
      { title: 'Client-Facing Summary', fields: ['Summary'] },
      { title: 'Acknowledgement', fields: ['Client signature', 'Trainer signature'] },
    ]} />
}
