import { all } from '../../../lib/db.ts'

export default defineEventHandler((event) => {
  requireUser(event, ['admin'])
  const users = all(`SELECT u.id, u.username, u.display_name, u.email, u.role, u.vendor_id, v.name AS vendor_name, u.disabled,
                     u.locked_until, u.created_at, u.last_login_at FROM users u LEFT JOIN vendors v ON v.vendor_id = u.vendor_id ORDER BY u.role, u.username`)
  const vendors = all('SELECT vendor_id, name FROM vendors ORDER BY name')
  return { users, vendors }
})
