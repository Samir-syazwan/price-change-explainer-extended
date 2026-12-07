// First run of the Windows installer: there is no account yet, so the person at the computer creates the first
// administrator in the browser. Allowed only while no account exists, only from this computer (127.0.0.1), and
// only in the installed program (or when an operator sets ALLOW_SETUP_PAGE=1). A server normally uses
// `npm run user:create` instead. There is never a default password.
import type { H3Event } from 'h3'
import { get } from '../lib/db.ts'
import { isInstalled, setting } from '../lib/settings.ts'

export function noAccounts(): boolean {
  return !get('SELECT 1 FROM users LIMIT 1')
}

export function setupAllowed(event: H3Event): boolean {
  if (!isInstalled() && setting('ALLOW_SETUP_PAGE') !== '1') return false
  const ip = getRequestIP(event) ?? ''          // the direct connection, never a forwarded header
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)
  return local && noAccounts()
}
