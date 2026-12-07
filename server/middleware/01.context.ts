// Runs before every request: gives it a request ID (sent back as X-Request-Id and written in every log line and
// audit record), loads the signed-in user from the session cookie, refuses cross-site form posts, and logs the
// result as one JSON line (PR-2). Bodies, cookies and passwords are never logged.
import { randomUUID } from 'node:crypto'
import { userForSession } from '../lib/auth.ts'
import { log } from '../lib/log.ts'

export default defineEventHandler((event) => {
  const requestId = randomUUID()
  const started = performance.now()
  event.context.requestId = requestId
  setResponseHeader(event, 'X-Request-Id', requestId)

  const path = event.path.split('?')[0] ?? ''
  if (!path.startsWith('/api/')) return

  event.context.user = userForSession(getCookie(event, SESSION_COOKIE))

  event.node.res.once('finish', () => {
    const status = event.node.res.statusCode
    log(status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info', 'request', {
      request_id: requestId, method: event.method, path, status,
      ms: Math.round(performance.now() - started), user: event.context.user?.username ?? null,
    })
  })

  // Changes must come from this site's own pages (the cookie is SameSite=Strict as well).
  if (!['GET', 'HEAD', 'OPTIONS'].includes(event.method)) {
    const origin = getRequestHeader(event, 'origin')
    const fetchSite = getRequestHeader(event, 'sec-fetch-site')
    const host = getRequestHeader(event, 'x-forwarded-host') ?? getRequestHeader(event, 'host')
    let bad = fetchSite === 'cross-site'
    if (origin && origin !== 'null') {
      try {
        bad ||= new URL(origin).host !== host
      }
      catch {
        bad = true
      }
    }
    if (bad) throw createError({ statusCode: 403, statusMessage: 'Request refused: it did not come from this site.' })
  }
})
