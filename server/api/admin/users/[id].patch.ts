// Disable or enable an account, unlock it, or set a new password. Each change ends the user's open sessions.
import { endAllSessions, hashPassword, passwordProblem } from '../../../lib/auth.ts'
import { audit } from '../../../lib/audit.ts'
import { db, get, run, tx } from '../../../lib/db.ts'
import { userUpdate } from '../../../../shared/schemas.ts'

export default defineEventHandler(async (event) => {
  const admin = requireUser(event, ['admin'])
  const id = idParam(event)
  const input = await body(event, userUpdate)
  const target = get<{ id: number, username: string, role: string, disabled: number }>('SELECT id, username, role, disabled FROM users WHERE id = ?', id)
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Account not found.' })
  if (input.disabled && target.id === admin.id) throw createError({ statusCode: 400, statusMessage: 'You cannot disable your own account.' })
  if (input.disabled && target.role === 'admin') {
    const others = get<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE role = \'admin\' AND disabled = 0 AND id <> ?', id)!.n
    if (!others) throw createError({ statusCode: 400, statusMessage: 'This is the last active administrator.' })
  }
  let hash: string | null = null
  if (input.password) {
    const problem = passwordProblem(input.password, target.username)
    if (problem) throw createError({ statusCode: 400, statusMessage: problem, data: { fields: { password: problem } } })
    hash = await hashPassword(input.password)
  }
  tx(db(), () => {
    if (input.disabled !== undefined && !!input.disabled !== !!target.disabled) {
      run('UPDATE users SET disabled = ? WHERE id = ?', input.disabled ? 1 : 0, id)
      audit({ actor: admin, action: input.disabled ? 'user_disabled' : 'user_enabled', entity: 'user', entityId: id,
        oldValue: { disabled: !!target.disabled }, newValue: { disabled: input.disabled }, requestId: event.context.requestId })
    }
    if (hash) {
      run('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', hash, id)
      audit({ actor: admin, action: 'password_reset', entity: 'user', entityId: id, requestId: event.context.requestId })
    }
    if (input.unlock) {
      run('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', id)
      audit({ actor: admin, action: 'user_unlocked', entity: 'user', entityId: id, requestId: event.context.requestId })
    }
  })
  if (input.disabled || hash) endAllSessions(id)
  return { ok: true }
})
