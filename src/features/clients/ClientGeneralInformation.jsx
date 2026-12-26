import ConflictReview from '../../components/ConflictReview.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import ClientPersonSelect from './ClientPersonSelect.jsx'
import ProfileInformation from '../../components/ProfileInformation.jsx'
import { profilePhone } from '../../app/contact.js'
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

function changedFields(latest, draft, contactOnly, notesEnabled) {
  const contact = value => [value?.name, value?.relationship, profilePhone(value)].filter(Boolean).join(' · ')
  return [
    ...latest.people.flatMap((saved, index) => {
      const next = draft.people[index]
      const label = draft.type === 'Couple' ? `Client ${index + 1} · ` : ''
      return [
        [label + 'Name', saved.name, next.name],
        [label + 'Phone', profilePhone(saved.phone), profilePhone(next.phone)],
        [label + 'Email', saved.email, next.email],
        [label + 'Birthday', formatDate(saved.birthday), formatDate(next.birthday)],
        [label + 'Gender', saved.gender, next.gender],
        [label + 'Emergency contact', contact(saved.emergencyContact), contact(next.emergencyContact)],
        ...(notesEnabled ? [[label + 'Health notes', saved.healthNotes, next.healthNotes]] : []),
      ]
    }),
    ...(!contactOnly ? [['Remarks', latest.remarks, draft.remarks]] : []),
  ]
}

function displayEmergency(contact) {
  if (!contact) return '—'
  if (typeof contact === 'string') return contact
  return <>{[contact.name, contact.relationship].filter(Boolean).join(' · ')} <span className="emergency-phone">{profilePhone(contact)}</span></>
}

export default function ClientGeneralInformation({ client, conflict, activePerson = 0, setActivePerson, membership, trainer, trainers = [], policy, ownerEditable, personalEditable = ownerEditable, contactOnly = false, activeEditor, setActiveEditor, onUpdate, onSaved, pendingDetails, loading = false, saveDisabled = false }) {
  const confirmAction = useActionConfirmation(JSON.stringify([client.id, personalEditable]), loading || saveDisabled)
  const beginReview = useReviewLifetime(!personalEditable, client.id)
  const value = (label, content) => loading ? <LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /> : content
  const [draft, setDraft] = useState(() => clientProfileDraft(client, policy))
  const [generalErrors, setGeneralErrors] = useState({})
  const generalFields = useRef(null)
  const reviewed = useRef(null)
  const [uncertain, setUncertain] = useState(false)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!saved || activeEditor) return
    setSaved(false)
    onSaved?.()
  }, [saved, activeEditor, onSaved])

  const beginEdit = () => {
    conflict?.reset()
    const pending = pendingDetails?.()
    const notesEnabled = !contactOnly && client.notesAvailable
    const resume = Boolean(pending && pending.people.length === client.people?.length &&
      pending.people.every((person, index) => person.id === client.people[index].id && (!Object.hasOwn(person, 'healthNotes') || notesEnabled)))
    const original = resume ? pending : client
    reviewed.current = {
      ...(notesEnabled && (!resume || Object.hasOwn(pending.people[0], 'healthNotes')) ? { notesEnabled: true } : {}),
      expectedVersion: resume ? pending.expectedVersion : client.version,
      people: (original.people ?? []).map(person => ({ id: person.id, expectedVersion: resume ? person.expectedVersion : person.version })),
    }
    // Capture the record and version together. A late read must never reset a resumed edit.
    const current = clientProfileDraft(client, policy)
    setDraft(resume ? { ...current, people: pending.people, remarks: pending.remarks } : current)
    setUncertain(resume)
    setGeneralErrors({})
    setActiveEditor('general')
  }

  const saveGeneral = async () => {
    if (!personalEditable || busy || loading || saveDisabled || conflict?.needsRead()) return
    const isCurrent = beginReview()
    const errors = clientStepErrors(draft, 'general', { requireComplete: false })
    if (Object.keys(errors).length) {
      setGeneralErrors({ ...errors, save: Object.values(errors)[0] })
      if (draft.type === 'Couple') setActivePerson(Number(Object.keys(errors)[0].split('.')[1]) || 0)
      return
    }
    const latest = conflict?.latest
    const proposal = latest ? { ...reviewed.current, expectedVersion: latest.version,
      people: latest.people.map(person => ({ id: person.id, expectedVersion: person.version })) } : reviewed.current
    await confirmAction({
      detail: latest && <ConflictReview fields={changedFields(latest, draft, contactOnly, proposal.notesEnabled)} />,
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
        }, uncertain ? { ...proposal, retryOnly: true } : proposal)
        setActiveEditor(null)
        setSaved(true)
      } catch (error) {
        setUncertain(error.commandPending === true)
        if (!isCurrent() || await conflict?.rejected(error, proposal.expectedVersion)) return
        setGeneralErrors({ save: error.message || 'Client information could not be saved.' })
      }
      finally { setBusy(false) }
    })
  }

  useEffect(() => {
    if (Object.keys(generalErrors).length) generalFields.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [generalErrors, activePerson])

  const editing = personalEditable && activeEditor === 'general'
  const people = editing ? draft.people : client.people
  // Older demo couples can have a single combined record with the account type in gender.
  const person = client.people?.length === 2 ? client.people[activePerson]
    : client.gender === 'Couple' ? { ...client, gender: '' } : client
  const assignedTrainers = clientPackageTrainers(client, trainer ? [...trainers, trainer] : trainers)

  return (
    <Panel className={activeEditor === 'general' ? 'detail-surface editing-section' : 'detail-surface'}>
      <div className="section-head">
        <h2>General Information</h2>

        {personalEditable && (activeEditor !== 'general' ? (
          <button data-action-size="edit"
            type="button"
            className="text-action"
            disabled={loading || Boolean(activeEditor)}
            onClick={beginEdit}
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
            <button data-action-size="form" type="button" className="primary-button" disabled={busy || saveDisabled || loading} onClick={saveGeneral} aria-busy={busy}>{busy ? <BusyLabel>Save</BusyLabel> : 'Save'}</button>
          </div>
        ))}
      </div>

      <ClientPersonSelect people={people} activePerson={activePerson} setActivePerson={setActivePerson} disabled={loading || busy} />
      {editing ? <fieldset className="onboarding-step-body" ref={generalFields} disabled={uncertain || busy}>
        {client.type === 'Couple' && client.people?.length !== 2 && <p className="helper">This older couple profile has one combined record. Review both clients’ names and details before saving.</p>}
        <ClientGeneralFields editing contactOnly={contactOnly} draft={draft} errors={generalErrors} activePerson={activePerson} setActivePerson={setActivePerson}
          onChange={patch => { setDraft(current => ({ ...current, ...patch })); setGeneralErrors({}) }} />
        {generalErrors.save && <FailureFeedback error={generalErrors.save} />}
      </fieldset> : <ProfileInformation record={person} loading={loading}>
        <div className="info-row"><span>Gym membership</span><strong>{value('Gym membership', membership ? 'Yes' : 'No')}</strong></div>
        <div className="info-row"><span>Start date</span><strong>{value('Start date', client.startDate ? formatDate(client.startDate) : '—')}</strong></div>
        <div className="info-row emergency-contact-row"><span>Emergency contact</span><strong>{value('Emergency contact', displayEmergency(person.emergencyContact))}</strong></div>
        <div className="info-row client-trainer-row">
          <span>Trainers</span>
          <div className="client-trainer-assignment" aria-label="Client Trainers">
            {loading ? <LoadingIndicator label="Loading trainers…" /> : assignedTrainers.length ? assignedTrainers.map(person => <strong key={person.id}>{person.name}</strong>) : <strong>—</strong>}
          </div>
        </div>
      </ProfileInformation>}
    </Panel>

  )
}
