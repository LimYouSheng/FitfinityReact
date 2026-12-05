import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LoadingIndicator from './LoadingIndicator.jsx'
import OnboardingField from './OnboardingField.jsx'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './EditGuardProvider.jsx'
import OwnerProfilePage from '../features/owner/OwnerProfilePage.jsx'
import SessionDetailsLoading from '../features/sessions/SessionDetailsLoading.jsx'
import ClientAssessments from '../features/clients/ClientAssessments.jsx'
import AssessmentHistoryDialog from '../features/clients/AssessmentHistoryDialog.jsx'
import { assessmentHistoryKey } from '../services/apiPortalClientReads.js'
import { ASSESSMENT_FORMS } from '../app/assessmentForms.js'

const wrap = node => render(<ActionConfirmationProvider><EditGuardProvider>{node}</EditGuardProvider></ActionConfirmationProvider>)
afterEach(cleanup)

describe('value-only loading structure', () => {
  it.each(['input', 'textarea', 'select'])('keeps the real %s control while its value is unknown', kind => {
    const child = kind === 'select' ? <select value="known" onChange={() => {}}><option value="known">Known value</option></select> : kind === 'textarea' ? <textarea rows={4} value="Known value" readOnly /> : <input value="Known value" readOnly />
    const { container } = render(<OnboardingField loading label="Field">{child}</OnboardingField>)
    const control = container.querySelector(kind)
    expect(control).toBeDisabled()
    expect(control).toHaveAttribute('tabindex', '-1')
    expect(container.querySelectorAll('.resource-loading-bar')).toHaveLength(1)
    expect(container.querySelector('.pending-field-control')).toHaveAttribute('aria-hidden', 'true')
    if (kind === 'textarea') expect(control).toHaveAttribute('rows', '4')
  })
  it.each([false, true])('shows cached assessment history immediately, including empty pages (%s)', empty => {
    const value = { items: empty ? [] : [{ revisionId: 'saved-revision', assessmentId: 'occasion', date: '2026-09-02', status: 'filled', revision: 1, actorName: 'Saved Trainer', savedAt: '2026-09-02T04:00:00Z' }], hasMore: false }
    const expectedKey = assessmentHistoryKey({ personId: 'person', formId: ASSESSMENT_FORMS[0].id })
    const services = { peekRead: vi.fn(({ key }) => key === expectedKey ? { value } : null), readAssessmentHistory: vi.fn(() => new Promise(() => {})) }
    wrap(<AssessmentHistoryDialog definition={ASSESSMENT_FORMS[0]} person={{ id: 'person', name: 'Client' }} services={services} onClose={() => {}} timeZone="Asia/Singapore" />)
    expect(document.querySelector('.resource-loading')).toBeNull()
    expect(screen.getByText(empty ? 'No saved records on this page.' : /Saved Trainer/)).toBeVisible()
    expect(services.peekRead).toHaveBeenCalledWith({ key: expectedKey })
  })
  it('renders exactly one shimmer for one value', () => {
    const { container } = render(<LoadingIndicator label="Loading name" />)
    expect(container.querySelectorAll('.resource-loading-bar')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Loading name')
  })
  it('keeps owner field labels and Edit visible before the profile response', () => {
    wrap(<OwnerProfilePage user={{ id: 'owner', name: 'Owner', status: 'active' }} services={{ ownerService: { getProfile: vi.fn(() => new Promise(() => {})) } }} />)
    for (const label of ['Name', 'Mobile Number', 'Email', 'Birthday', 'Gender', 'Role']) expect(screen.getByText(label, { exact: true })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled()
    expect(document.querySelectorAll('.profile-info-grid .resource-loading-bar')).toHaveLength(5)
  })
  it('retains session grids, exercise fields and disabled controls without claiming any status', () => {
    const { container } = wrap(<SessionDetailsLoading />)
    for (const heading of ['Session Overview', 'Exercise Plan', 'Session Outcome', 'Client-Facing Summary', 'Acknowledgement']) expect(screen.getByRole('heading', { name: heading })).toBeVisible()
    expect(container.querySelectorAll('.session-overview-grid > .session-overview-item')).toHaveLength(4)
    for (const label of ['Weight', 'Reps', 'Rounds', 'Rest']) expect(screen.getByText(label, { exact: true })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Postpone' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Export Summary' })).toHaveClass('session-share-summary')
    expect(screen.getByRole('button', { name: 'Client Sign' })).toBeDisabled()
    expect(container.querySelectorAll('.status-badge.green,.status-badge.amber,.status-badge.blue,.status-badge.red')).toHaveLength(0)
    expect(container.querySelector('.resource-scaffold')).toBeNull()
    for (const value of container.querySelectorAll('.resource-loading')) expect(value.querySelectorAll('.resource-loading-bar')).toHaveLength(1)
  })
  it('renders every health form while statuses are unknown, without instructions or fabricated results', () => {
    const { container } = render(<ClientAssessments people={[{name:'Client', assessments:{}}]} activePerson={0} loading readOnly />)
    const cards = container.querySelectorAll('.assessment-card')
    expect(cards).toHaveLength(11)
    for (const card of cards) { expect(card).toBeDisabled(); expect(card.querySelectorAll('.resource-loading-bar')).toHaveLength(1) }
    expect(screen.queryByText(/Green means/)).not.toBeInTheDocument()
    expect(screen.queryByText('Not filled', {exact:true})).not.toBeInTheDocument()
    expect(container.querySelector('.is-filled')).toBeNull()
  })
})
