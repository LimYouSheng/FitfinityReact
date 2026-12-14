import FailureFeedback from '../../components/FailureFeedback.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'
import { useEffect, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import ClientGeneralFields from './ClientGeneralFields.jsx'
import { clientProfileDraft, clientStepErrors } from '../../app/clientOnboarding.js'
import { clientPackageTrainers } from '../../app/clientPackages.js'
import { formatDate } from '../../utils/date.js'

function displayPhone(phone) {
  if (!phone) return '—'
  return typeof phone === 'string' ? phone : `${phone.countryCode} ${phone.number}`.trim()
}

function displayEmergency(contact) {
  if (!contact) return '—'
  if (typeof contact === 'string') return contact
  return [contact.name, contact.relationship, displayPhone(contact)].filter(Boolean).join(' · ')
}

export default function ClientGeneralInformation({ client, membership, trainer, trainers = [], policy, ownerEditable, personalEditable = ownerEditable, contactOnly = false, activeEditor, setActiveEditor, onUpdate, onSaved, loading = false, saveDisabled = false }) {
  const confirmAction = useActionConfirmation()
  const beginReview = useReviewLifetime(loading || saveDisabled || !personalEditable, client.id)
  const value = (label, content) => loading ? <LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /> : content
  const [draft, setDraft] = useState(() => clientProfileDraft(client, policy))
  const [activePerson, setActivePerson] = useState(0)
  const [generalErrors, setGeneralErrors] = useState({})
  const generalFields = useRef(null)
  const reviewed = useRef(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const draftIdentity = useRef({ id: client.id, status: client.status })
  useEffect(() => {
    const changed = draftIdentity.current.id !== client.id || draftIdentity.current.status !== client.status
    // Refresh read-only values; an ordinary snapshot refresh must preserve edits.
    if (changed || !activeEditor) setDraft(clientProfileDraft(client, policy))
    draftIdentity.current = { id: client.id, status: client.status }
  }, [activeEditor, client, policy])

  useEffect(() => {
    if (!saved || activeEditor) return
    setSaved(false)
    onSaved?.()
  }, [saved, activeEditor, onSaved])

  const saveGeneral = async () => {
    if (!personalEditable || busy || loading || saveDisabled) return
    const isCurrent = beginReview()
    const errors = clientStepErrors(draft, 'general', { requireComplete: false })
    if (Object.keys(errors).length) {
      setGeneralErrors({ ...errors, save: `Client information not saved. ${Object.values(errors)[0]}` })
      setActivePerson(Number(Object.keys(errors)[0].split('.')[1]) || 0)
      return
    }
    await confirmAction({
      title: 'Save client information?',
      message: 'This will update the client’s contact and personal information.',
      confirmLabel: 'Save Changes',
    }, async () => {
      if (!isCurrent()) return
      try {
        setBusy(true)
        await onUpdate({
          people: contactOnly ? draft.people.map(person => ({ ...person, healthNotes: '' })) : draft.people,
          remarks: contactOnly ? '' : draft.remarks,
          genderPreference: draft.genderPreference,
        }, reviewed.current)
        setActiveEditor(null)
        setSaved(true)
      } catch (error) { setGeneralErrors({ save: error.message || 'Client information could not be saved.' }) }
      finally { setBusy(false) }
    })
  }

  useEffect(() => {
    if (Object.keys(generalErrors).length) generalFields.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [generalErrors, activePerson])

  const assignedTrainers = clientPackageTrainers(client, trainer ? [...trainers, trainer] : trainers)

  return (
    <Panel className={activeEditor === 'general' ? 'editing-section' : ''}>
      <div className="section-head">
        <h2>General Information</h2>

        {personalEditable && (activeEditor !== 'general' ? (
          <button data-action-size="edit"
            type="button"
            className="text-action"
            disabled={loading || Boolean(activeEditor)}
            onClick={() => { reviewed.current = { ...(!contactOnly && client.notesAvailable ? { notesEnabled: true } : {}), expectedVersion: client.version, people: (client.people ?? []).map(person => ({ id: person.id, expectedVersion: person.version })) }; setGeneralErrors({}); setActivePerson(0); setActiveEditor('general') }}
          >
            Edit
          </button>
        ) : (
          <div className="exercise-edit-actions">
            <button data-action-size="form"
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => {
                setDraft(clientProfileDraft(client, policy))
                setActiveEditor(null)
              }}
            >
              Cancel
            </button>
            <button data-action-size="form" type="button" className="primary-button" disabled={busy || saveDisabled || loading} onClick={saveGeneral}>Save</button>
          </div>
        ))}
      </div>

      {personalEditable && activeEditor === 'general' ? <div ref={generalFields}>
        {client.type === 'Couple' && client.people?.length !== 2 && <p className="helper">This older couple profile has one combined record. Review both clients’ names and details before saving.</p>}
        <ClientGeneralFields editing contactOnly={contactOnly} draft={draft} errors={generalErrors} activePerson={activePerson} setActivePerson={setActivePerson}
          onChange={patch => { setDraft(current => ({ ...current, ...patch })); setGeneralErrors({}) }} />
        {generalErrors.save && <FailureFeedback error={generalErrors.save} />}
      </div> : <div className="info-list profile-info-grid">
        <div className="info-row"><span>Name</span><strong>{value('Name', client.name)}</strong></div>
        <div className="info-row"><span>Gym membership</span><strong>{value('Gym membership', membership ? 'Included' : 'Not included')}</strong></div>
        <div className="info-row"><span>Phone</span><strong>{value('Phone', displayPhone(client.phone))}</strong></div>
        {[['Email', 'email'], ['Birthday', 'birthday'], ['Gender', 'gender']].map(([label, key]) => (
          <div className="info-row" key={key}><span>{label}</span><strong>{value(label, key === 'birthday' ? formatDate(client[key]) : client[key])}</strong></div>
        ))}
        <div className="info-row emergency-contact-row"><span>Emergency contact</span><strong>{value('Emergency contact', displayEmergency(client.emergencyContact))}</strong></div>
        <div className="info-row"><span>Gender preference</span><strong>{value('Gender preference', client.genderPreference)}</strong></div>

        <div className="info-row">
          <span>Start date</span>
          <strong>{value('Start date', formatDate(client.startDate))}</strong>
        </div>

        <div className="info-row client-trainer-row">
          <span>Trainers</span>
          <div className="client-trainer-assignment" aria-label="Client Trainers">
            {loading ? <LoadingIndicator label="Loading trainers…" /> : assignedTrainers.length ? assignedTrainers.map(person => <strong key={person.id}>{person.name}</strong>) : <strong>—</strong>}
          </div>
        </div>

      </div>}
    </Panel>

  )
}
