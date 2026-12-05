import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import LoadingIndicator from './LoadingIndicator.jsx'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { EditGuardProvider } from './EditGuardProvider.jsx'
import OwnerProfilePage from '../features/owner/OwnerProfilePage.jsx'
import SessionDetailsLoading from '../features/sessions/SessionDetailsLoading.jsx'
import ClientAssessments from '../features/clients/ClientAssessments.jsx'

const wrap = node => render(<ActionConfirmationProvider><EditGuardProvider>{node}</EditGuardProvider></ActionConfirmationProvider>)

describe('value-only loading structure', () => {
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
