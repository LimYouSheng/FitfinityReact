// Only the public prompt type and server-issued deadline may survive document loss.
// The HttpOnly flow cookie remains the authority for every challenge submission.
const key = 'fitfinity.pending-mfa'
const supported = value => ['SOFTWARE_TOKEN_MFA', 'MFA_SETUP'].includes(value?.challenge) &&
  typeof value.expiresAt === 'string' && Date.parse(value.expiresAt) > Date.now()

export function readPendingMfa() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(key))
    if (supported(stored)) return { challenge: stored.challenge, expiresAt: stored.expiresAt }
    sessionStorage.removeItem(key)
  } catch { /* A live prompt still works when the browser disables storage. */ }
  return null
}

export function rememberPendingMfa(value) {
  try {
    if (supported(value)) {
      sessionStorage.setItem(key, JSON.stringify({ challenge: value.challenge, expiresAt: value.expiresAt }))
    } else sessionStorage.removeItem(key)
  } catch { /* Keep the live prompt in memory. */ }
}
