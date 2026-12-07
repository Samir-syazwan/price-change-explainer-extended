// Helpers for server routes: who is signed in, role checks, input checks, and turning known errors into
// plain-language replies. Every route uses these, so no route can forget a check.
import type { H3Event } from 'h3'
import type { ZodType } from 'zod'
import type { Role, User } from '../lib/auth.ts'
import { WorkflowError } from '../lib/submissions.ts'
import { setting } from '../lib/settings.ts'

export const SESSION_COOKIE = 'pce_session'

/** The signed-in user, or a 401. With roles, also a 403 when the user's role is not one of them. */
export function requireUser(event: H3Event, roles?: Role[]): User {
  const user = event.context.user as User | null
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Please sign in.' })
  if (roles && !roles.includes(user.role)) {
    throw createError({ statusCode: 403, statusMessage: 'Your account is not allowed to do this.' })
  }
  return user
}

/** Parse input with a shared schema; a 400 lists each field's problem in plain words. */
export function check<T>(schema: ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input)
  if (r.success) return r.data
  const fields: Record<string, string> = {}
  for (const issue of r.error.issues) {
    const key = issue.path.join('.') || 'form'
    fields[key] ??= issue.message
  }
  throw createError({ statusCode: 400, statusMessage: 'Please check the highlighted fields.', data: { fields } })
}

export async function body<T>(event: H3Event, schema: ZodType<T>): Promise<T> {
  let raw: unknown
  try {
    raw = await readBody(event)
  }
  catch {
    throw createError({ statusCode: 400, statusMessage: 'The request could not be read.' })
  }
  return check(schema, raw)
}

/** Run route logic; WorkflowError becomes a reply with its own status and message. */
export function guarded<T>(fn: () => T): T {
  try {
    return fn()
  }
  catch (e) {
    if (e instanceof WorkflowError) throw createError({ statusCode: e.status, statusMessage: e.message })
    throw e
  }
}

export function clientIp(event: H3Event): string {
  return getRequestIP(event, { xForwardedFor: setting('TRUST_PROXY') === '1' }) ?? 'unknown'
}

export function isHttps(event: H3Event): boolean {
  if (setting('COOKIE_SECURE') === '1') return true
  if (setting('COOKIE_SECURE') === '0') return false
  return getRequestProtocol(event, { xForwardedProto: setting('TRUST_PROXY') === '1' }) === 'https'
}

export function idParam(event: H3Event): number {
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) throw createError({ statusCode: 400, statusMessage: 'Bad id.' })
  return id
}
