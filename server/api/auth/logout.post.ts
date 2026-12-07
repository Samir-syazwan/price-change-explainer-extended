import { endSession } from '../../lib/auth.ts'
import { audit } from '../../lib/audit.ts'

export default defineEventHandler((event) => {
  const user = event.context.user
  endSession(getCookie(event, SESSION_COOKIE))
  deleteCookie(event, SESSION_COOKIE, { path: '/' })
  if (user) audit({ actor: user, action: 'logout', requestId: event.context.requestId })
  return { ok: true }
})
