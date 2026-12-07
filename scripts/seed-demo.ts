// Demo data for a test or training system (never production): demo accounts with RANDOM passwords printed once
// (there is no default password), and pending submissions made from the suppliers' own 2027 quotes in the
// price lists, with their own remarks as the reason.
//   npm run seed:demo                  (after npm run import)
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { readdirSync } from 'node:fs'
import { createUser } from '../server/lib/auth.ts'
import { all, get } from '../server/lib/db.ts'
import { readPriceList } from '../server/lib/excel.ts'
import { IssueLog } from '../server/lib/issues.ts'
import { setting } from '../server/lib/settings.ts'
import { createSubmission } from '../server/lib/submissions.ts'
import { SupplierMatcher } from '../server/lib/suppliers.ts'
import type { User } from '../server/lib/auth.ts'

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
  console.error('NODE_ENV is production: demo data is for test systems only (add --force if you are sure).')
  process.exit(2)
}
if (!get('SELECT 1 FROM products LIMIT 1')) {
  console.error('Run the import first (npm run import).')
  process.exit(2)
}
const company = process.argv.find(a => !a.startsWith('-') && a !== process.argv[0] && a !== process.argv[1]) ?? setting('COMPANY_FILES_DIR')
if (!company) {
  console.error('Set COMPANY_FILES_DIR or pass the company files folder.')
  process.exit(2)
}

const costingDate = get<{ d: string }>('SELECT MAX(sap_costing_date) AS d FROM products')!.d
const matcher = new SupplierMatcher(all<{ vendor_id: string, name: string }>('SELECT vendor_id, name FROM vendors'))
const quotes = []
for (const f of readdirSync(join(company, 'price_lists')).filter(f => f.toLowerCase().endsWith('.xlsx'))) {
  for (const r of await readPriceList(join(company, 'price_lists', f), matcher, new IssueLog())) {
    if (r.effective_date > costingDate && r.vendor_id && r.price && r.currency && r.reason && r.reason.trim().length >= 10) quotes.push(r)
  }
}
const byVendor = new Map<string, typeof quotes>()
for (const q of quotes) byVendor.set(q.vendor_id!, [...(byVendor.get(q.vendor_id!) ?? []), q])
const vendors = [...byVendor.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3)

const created: [string, string, string][] = []
const pw = () => randomBytes(12).toString('base64url')
const sys = { id: null, username: 'seed-demo' }
async function account(username: string, display: string, role: User['role'], vendor?: string) {
  if (get('SELECT 1 FROM users WHERE username = ?', username)) return get<{ id: number }>('SELECT id FROM users WHERE username = ?', username)!.id
  const p = pw()
  const id = await createUser({ username, display_name: display, role, vendor_id: vendor ?? null, password: p }, sys)
  created.push([username, role, p])
  return id
}
await account('demo.admin', 'Demo Administrator', 'admin')
await account('demo.manager', 'Demo Item Manager', 'item_manager')
await account('demo.procurement', 'Demo Procurement', 'procurement')
let made = 0
for (const [n, [vendor, qs]] of vendors.entries()) {
  const id = await account(`demo.supplier${n + 1}`, `Demo user, ${get<{ name: string }>('SELECT name FROM vendors WHERE vendor_id = ?', vendor)?.name ?? vendor}`, 'supplier', vendor)
  const user = { id, username: `demo.supplier${n + 1}`, vendor_id: vendor }
  for (const q of qs) {
    // Some price lists have no "per" column: use the per of the supplier's SAP price for the item, as SAP does
    const sapPer = get<{ per: number }>('SELECT per FROM sap_prices WHERE item_id = ? AND vendor_id = ? ORDER BY valid_from DESC LIMIT 1', q.item_id, vendor)?.per
    const per = (q.per ?? sapPer ?? 1) as 1 | 100 | 1000
    try {
      createSubmission({ item_id: q.item_id, price: q.price!, currency: q.currency!, per: [1, 100, 1000].includes(per) ? per : 1, effective_date: q.effective_date, reason: q.reason!.trim() }, user)
      made++
    }
    catch (e) {
      console.log(`skipped ${q.source}: ${(e as Error).message}`)
    }
  }
}
console.log(`\n${made} pending submissions created from the suppliers' 2027 quotes.`)
if (created.length) {
  console.log('\nDemo accounts (passwords shown ONCE; write them down for the demo):')
  for (const [u, r, p] of created) console.log(`  ${u.padEnd(20)} ${r.padEnd(13)} ${p}`)
}
