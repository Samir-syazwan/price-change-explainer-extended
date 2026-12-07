import type { User } from '../lib/auth.ts'
import { get } from '../lib/db.ts'

/** What the browser may know about the signed-in user. */
export function publicUser(u: User) {
  const vendor = u.vendor_id ? get<{ name: string }>('SELECT name FROM vendors WHERE vendor_id = ?', u.vendor_id) : undefined
  return { id: u.id, username: u.username, display_name: u.display_name, role: u.role, vendor_id: u.vendor_id, vendor_name: vendor?.name ?? null }
}
