/** Keep provider diagnostics and account eligibility out of public sign-in feedback. */
export function authFeedback(failure, stage) {
  if (failure.code === 'AUTH_RATE_LIMITED') return 'Too many attempts. Please try again later.'
  if (stage === 'password' && failure.code === 'AUTH_FAILED') return 'Incorrect email or password.'
  if (stage === 'verification' && ['INVALID_CODE', 'AUTH_FAILED'].includes(failure.code)) {
    return 'Incorrect verification code. Try again.'
  }
  if (stage === 'reset' && failure.code === 'INVALID_CODE') return 'Invalid or expired recovery code. Check the code or request a new one.'
  return failure.message
}
