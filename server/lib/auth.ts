// Accounts and sessions (PR-6). Passwords hashed with bcrypt; sessions are random tokens of which only a SHA-256
// hash is stored; failed sign-ins are rate limited and lock the account; every sign-in is audited.
import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { audit } from './audit.ts'
import { db, get, now, run, tx } from './db.ts'
import { allow } from './ratelimit.ts'
import { numberSetting } from './settings.ts'

export type Role = 'supplier' | 'item_manager' | 'procurement' | 'admin'
export const ROLES: Role[] = ['supplier', 'item_manager', 'procurement', 'admin']

export interface User {
  id: number
  username: string
  display_name: string
  email: string | null
  role: Role
  vendor_id: string | null
  disabled: number
}

const BCRYPT_COST = 12
export const MAX_FAILED = 5
export const LOCK_MINUTES = 15

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST)
}

/** Password rule, explained in plain words when it fails. */
export function passwordProblem(password: string, username = ''): string | null {
  if (password.length < 12) return 'Use at least 12 characters.'
  if (password.length > 128) return 'Use at most 128 characters.'
  if (username && password.toLowerCase().includes(username.toLowerCase())) return 'The password must not contain the user name.'
  if (/^(.)\1+$/.test(password) || /^(password|123456)/i.test(password)) return 'This password is too easy to guess.'
  return null
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

export function createSession(userId: number): { token: string, expires: Date } {
  const token = randomBytes(32).toString('base64url')
  const expires = new Date(Date.now() + numberSetting('SESSION_HOURS', 8) * 3600_000)
  run('INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', sha256(token), userId, now(), expires.toISOString())
  return { token, expires }
}

export function userForSession(token: string | undefined): User | null {
  if (!token || token.length > 100) return null
  const row = get<User & { expires_at: string }>(
    `SELECT u.id, u.username, u.display_name, u.email, u.role, u.vendor_id, u.disabled, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`, sha256(token))
  if (!row || row.disabled || row.expires_at < now()) return null
  const { expires_at: _e, ...user } = row
  return user
}

export function endSession(token: string | undefined): void {
  if (token) run('DELETE FROM sessions WHERE id_hash = ?', sha256(token))
}

export function endAllSessions(userId: number): void {
  run('DELETE FROM sessions WHERE user_id = ?', userId)
}

// A fixed hash to compare against when the user does not exist, so timing does not reveal valid user names.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-just-timing', 10)

export type LoginResult = { ok: true, user: User, token: string, expires: Date } | { ok: false, status: number, message: string }

export async function login(username: string, password: string, ip: string, requestId?: string): Promise<LoginResult> {
  const generic = { ok: false as const, status: 401, message: 'User name or password is wrong.' }
  if (!allow(`login-ip:${ip}`, numberSetting('LOGIN_LIMIT_PER_IP', 20), 10 * 60_000)) {
    return { ok: false, status: 429, message: 'Too many sign-in attempts from this computer. Wait 10 minutes and try again.' }
  }
  const row = get<User & { password_hash: string, failed_logins: number, locked_until: string | null }>(
    'SELECT * FROM users WHERE username = ?', username)
  if (!row) {
    await bcrypt.compare(password, DUMMY_HASH)
    audit({ actor: { id: null, username }, action: 'login_failed', reason: 'unknown user', requestId })
    return generic
  }
  const actor = { id: row.id, username: row.username }
  if (row.disabled) {
    await bcrypt.compare(password, DUMMY_HASH)
    audit({ actor, action: 'login_failed', reason: 'account disabled', requestId })
    return generic
  }
  if (row.locked_until && row.locked_until > now()) {
    audit({ actor, action: 'login_failed', reason: 'account locked', requestId })
    return { ok: false, status: 423, message: `Too many wrong passwords: this account is locked for ${LOCK_MINUTES} minutes. Ask an administrator if you need it sooner.` }
  }
  if (!(await bcrypt.compare(password, row.password_hash))) {
    const failed = row.failed_logins + 1
    const lock = failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null
    tx(db(), () => {
      run('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', lock ? 0 : failed, lock, row.id)
      audit({ actor, action: lock ? 'account_locked' : 'login_failed', reason: lock ? `${MAX_FAILED} wrong passwords` : 'wrong password', requestId })
    })
    return generic
  }
  run('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', now(), row.id)
  audit({ actor, action: 'login', requestId })
  const { token, expires } = createSession(row.id)
  const { password_hash: _h, failed_logins: _f, locked_until: _l, ...user } = row
  return { ok: true, user, token, expires }
}

export async function createUser(input: { username: string, display_name: string, email?: string | null, role: Role, vendor_id?: string | null, password: string },
  actor: { id: number | null, username: string }, requestId?: string): Promise<number> {
  const hash = await hashPassword(input.password)
  return tx(db(), () => {
    const id = Number(run(`INSERT INTO users (username, display_name, email, role, vendor_id, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      input.username, input.display_name, input.email ?? null, input.role, input.role === 'supplier' ? input.vendor_id ?? null : null, hash, now()).lastInsertRowid)
    audit({ actor, action: 'user_created', entity: 'user', entityId: id,
      newValue: { username: input.username, role: input.role, vendor_id: input.vendor_id ?? null }, requestId })
    return id
  })
}
