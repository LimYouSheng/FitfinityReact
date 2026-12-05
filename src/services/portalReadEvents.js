/** Background read evidence is delivered to the mounted account owner. */
export const PORTAL_READ_FAILED = 'fitfinity:read-failed'
export const portalReadScope = (user, generation) => `${user.id}/${user.role}/${generation}`
