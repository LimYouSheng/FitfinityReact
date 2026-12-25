import { directoryPageKey } from './apiPortalDirectory.js'
import { portalViewKey } from './apiPortalViews.js'
import { sessionPageKey } from './apiPortalSessionPage.js'
import { clientReadKey } from './apiPortalClientReads.js'
import { clientProgressKey } from './apiSessionOutcomes.js'
import { catalogueKey } from './apiPortalCatalogue.js'
import { contentPageKey } from './apiPortalContent.js'

/** Prepare the authorized initial views belonging to one bounded roster page. */
export async function prepareInitialDetails(kind, page, { user, capabilities, read, retain }) {
  const manager = ['owner', 'admin'].includes(user.role)
  const items = [...(page?.items ?? [])]
  const prepare = async item => {
    if (kind === 'sessions') await retain(portalViewKey({ view: 'session', subject: item.id }), () => read.session(item.id))
    if (kind === 'clients' || kind === 'trainers') {
      const detail = await retain(directoryPageKey({ resource: kind, subject: item.id }), () => read.directory({ resource: kind, subject: item.id }))
      const record = detail.items[0]
      if (kind === 'clients') {
        if (capabilities.clientNoteWrites && detail.scope.coachingNotes) await retain(clientReadKey('notes', record), () => read.notes(record))
        if (manager && capabilities.clientAssessmentWorkflows) await retain(clientReadKey('assessments', record), () => read.assessments(record))
        if (capabilities.sessionOutcomeWrites && detail.scope.coachingNotes && !detail.progressDeferred) await retain(clientProgressKey({ id: item.id, includeCounts: true }), () => read.progress(item.id))
        if (capabilities.sessionReads) for (const period of ['history', 'upcoming']) {
          const query = { client: item.id, period }
          await retain(sessionPageKey(query), () => read.sessions(query))
        }
      } else if (manager) {
        if (capabilities.trainerEmailWrites) await retain(`details/trainers/${item.id}/email-change`, () => read.email(item.id))
        const query = { resource: 'clients', trainer: item.id, assigned: true }
        await retain(directoryPageKey(query), () => read.directory(query))
      }
    }
    if (kind === 'packages' || kind === 'exercises') await retain(catalogueKey({ resource: kind, subject: item.id }), () => read.catalogue({ resource: kind, subject: item.id }, kind === 'packages' ? { items: [item], categories: page.categories, currentPage: 1, pageCount: 1, total: 1 } : undefined))
    if (kind === 'admins') await retain(`details/admins/${JSON.stringify(item.id)}`, () => read.admin(item))
    if (kind === 'content') await retain(contentPageKey({ subject: item.id }), () => read.content({ subject: item.id }))
  }
  // Initial readiness is foreground work: fill the existing three-request limit, keeping groups ordered.
  let failure
  const worker = async () => {
    while (items.length && !failure) {
      try { await prepare(items.shift()) }
      catch (error) { failure ??= error }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  if (failure) throw failure
}
