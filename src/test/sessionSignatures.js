import { mockDb } from '../services/mockDb.js'
import { sessionService } from '../services/sessionService.js'
import { currentSessionSignoffs } from '../app/sessionSignoffs.js'
import { signatureFixture } from './fixtures/signature.js'

/** Establish real signature prerequisites for tests of completion, credits and recovery. */
export async function prepareSessionSignatures(sessionId, acknowledgement = {}) {
  const db = mockDb.read()
  const session = db.sessions.find(row => row.id === sessionId)
  if (session.acknowledgement?.method === 'signature') return
  const trainer = db.users.find(row => row.role === 'trainer' && row.trainerId === session.trainerId)
  if (!trainer) throw new Error('The test session needs its assigned trainer account.')
  const signatures = currentSessionSignoffs(session)
  if (!signatures.some(row => row.kind === 'trainer')) await sessionService.signoff(sessionId, {
    kind: 'trainer', signerName: trainer.name, signature: signatureFixture,
  }, trainer)
  if (acknowledgement.method === 'signature' && !signatures.some(row => row.kind === 'client')) await sessionService.signoff(sessionId, {
    kind: 'client', signerName: acknowledgement.signerName, signature: acknowledgement.signature,
  }, trainer)
}
