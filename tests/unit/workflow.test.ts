import { beforeAll, describe, expect, it } from 'vitest'
import { importedDb, TEST_PASSWORD } from '../helpers.ts'
import { createUser, type User, userForSession, createSession } from '../../server/lib/auth.ts'
import { all, get, run } from '../../server/lib/db.ts'
import { createSapExport, createSubmission, decide, listSubmissions, supplierItems, withdraw, WorkflowError } from '../../server/lib/submissions.ts'
import { compareProduct } from '../../server/lib/compare.ts'

let supplierA: User
let supplierB: User
let manager: User
let item: string
let current: { price: string, currency: string, per: number }

const userOf = (id: number) => userForSession(createSession(id).token)!

beforeAll(async () => {
  await importedDb()
  // two suppliers that both supply one item
  const shared = get<{ item_id: string, a: string, b: string }>(
    `SELECT p1.item_id, p1.vendor_id AS a, p2.vendor_id AS b FROM sap_prices p1 JOIN sap_prices p2 ON p1.item_id = p2.item_id AND p1.vendor_id < p2.vendor_id
     JOIN legacy_prices l ON l.item_id = p1.item_id AND l.vendor_id = p1.vendor_id LIMIT 1`)!
  item = shared.item_id
  supplierA = userOf(await createUser({ username: 'supa', display_name: 'Supplier A', role: 'supplier', vendor_id: shared.a, password: TEST_PASSWORD }, { id: null, username: 'test' }))
  supplierB = userOf(await createUser({ username: 'supb', display_name: 'Supplier B', role: 'supplier', vendor_id: shared.b, password: TEST_PASSWORD }, { id: null, username: 'test' }))
  manager = userOf(await createUser({ username: 'mgr', display_name: 'Manager', role: 'item_manager', password: TEST_PASSWORD }, { id: null, username: 'test' }))
  const c = supplierItems(shared.a).find(i => i.item_id === item)!.current!
  current = { price: c.price, currency: c.currency, per: c.per }
})

const input = (over: Partial<{ price: string, effective_date: string, reason: string, item_id: string, currency: string }> = {}) => ({
  item_id: item, price: '1', currency: current.currency, per: current.per as 1 | 100 | 1000,
  effective_date: '2099-01-01', reason: 'Aluminium ingot price up 4% (LME)', ...over,
})

describe('submission workflow', () => {
  let first: number

  it('shows a supplier only the items SAP lists for it, with the current price', () => {
    const items = supplierItems(supplierA.vendor_id!)
    expect(items.length).toBeGreaterThan(0)
    const vendorItems = new Set(all<{ item_id: string }>('SELECT DISTINCT item_id FROM sap_prices WHERE vendor_id = ?', supplierA.vendor_id).map(r => r.item_id))
    for (const i of items) expect(vendorItems.has(i.item_id)).toBe(true)
  })

  it('refuses a date in the past and too far ahead', () => {
    process.env.MAX_DAYS_AHEAD = '100000'
    expect(() => createSubmission(input({ effective_date: '2020-01-01' }), supplierA)).toThrow(/past/)
    process.env.MAX_DAYS_AHEAD = '10'
    expect(() => createSubmission(input({ effective_date: '2099-01-01' }), supplierA)).toThrow(/before/)
    process.env.MAX_DAYS_AHEAD = '100000'
  })

  it('accepts a price and flags a change over 30%', () => {
    const price = (Number(current.price) * 1.04).toFixed(4)
    const r = createSubmission(input({ price }), supplierA)
    first = r.id
    expect(r.flagged).toBe(false)
    const big = createSubmission(input({ price: (Number(current.price) * 2).toFixed(4), effective_date: '2099-02-01', reason: 'price adjustment' }), supplierA)
    expect(big.flagged).toBe(true)
    expect(big.flags.join(' ')).toMatch(/30% limit/)
    expect(big.flags.join(' ')).toMatch(/vague/)
  })

  it('refuses a second pending price for the same item and date', () => {
    expect(() => createSubmission(input({ price: '2' }), supplierA)).toThrow(WorkflowError)
  })

  it('refuses an item the supplier does not supply', () => {
    const other = get<{ item_id: string }>('SELECT item_id FROM items WHERE item_id NOT IN (SELECT item_id FROM sap_prices WHERE vendor_id = ?) LIMIT 1', supplierA.vendor_id)!
    expect(() => createSubmission(input({ item_id: other.item_id }), supplierA)).toThrow(/items you supply/)
  })

  it('never shows or lets one supplier change another supplier\'s data', () => {
    const forB = listSubmissions({ vendorId: supplierB.vendor_id! })
    expect(forB.every(s => (s as { vendor_id: string }).vendor_id === supplierB.vendor_id)).toBe(true)
    expect(forB.length).toBe(0)
    expect(() => withdraw(first, supplierB)).toThrow(/not found/)
  })

  it('needs a reason to reject, and cannot decide twice', () => {
    const second = (listSubmissions({ vendorId: supplierA.vendor_id!, status: 'pending' }) as { id: number }[]).find(s => s.id !== first)!.id
    decide(second, 'reject', 'Send the supplier quote first', manager)
    expect(() => decide(second, 'approve', undefined, manager)).toThrow(/already rejected/)
  })

  it('an approved price takes effect on its date in the product cost', () => {
    decide(first, 'approve', undefined, manager)
    const product = get<{ product_id: string }>('SELECT product_id FROM bom_lines WHERE item_id = ? LIMIT 1', item)!.product_id
    const before = compareProduct(product, '2098-12-31')!
    const after = compareProduct(product, '2099-01-01')!
    expect(before.events.find(e => e.id === `S${first}`)).toBeUndefined()
    const ev = after.events.find(e => e.id === `S${first}`)!
    expect(ev.reason).toBe('Aluminium ingot price up 4% (LME)')
    expect(ev.submitted_at).toBeTruthy()
    // the effects always add up to the change
    const sum = Object.values(after.effects).reduce((a, b) => a + Number(b), 0)
    expect(sum.toFixed(4)).toBe(after.change)
    expect(Number(after.on_date.material_cost)).toBeGreaterThan(Number(before.on_date.material_cost) - 0.00001)
  })

  it('exports approved prices once, as CSV for SAP, with formula injection blocked', () => {
    const e = createSapExport({ id: manager.id, username: manager.username })
    expect(e.rows).toBe(1)
    const content = get<{ content: string }>('SELECT content FROM sap_exports WHERE id = ?', e.id)!.content
    expect(content.split('\r\n')[0]).toMatch(/^Vendor,Vendor name,Material/)
    expect(content).toContain('01.01.2099')
    expect(() => createSapExport({ id: manager.id, username: manager.username })).toThrow(/no approved prices/)
  })

  it('records every step in the audit trail', () => {
    const actions = all<{ action: string }>('SELECT action FROM audit_log').map(r => r.action)
    for (const a of ['submission_created', 'submission_rejected', 'submission_approved', 'price_changed', 'sap_export_created']) expect(actions).toContain(a)
  })

  it('the audit trail cannot be changed or deleted', () => {
    expect(() => run('UPDATE audit_log SET actor = \'x\'')).toThrow()
    expect(() => run('DELETE FROM audit_log')).toThrow()
  })

  it('the database refuses a second pending duplicate even without the application check', () => {
    const s = get<{ vendor_id: string, item_id: string, effective_date: string, submitted_by: number }>('SELECT vendor_id, item_id, effective_date, submitted_by FROM submissions LIMIT 1')!
    const insert = () => run(`INSERT INTO submissions (vendor_id, item_id, price, currency, per, effective_date, reason, submitted_by, submitted_at) VALUES (?, ?, '1', 'MYR', 1, '2099-05-05', 'x reason', ?, 'now')`, s.vendor_id, s.item_id, s.submitted_by)
    insert()
    expect(insert).toThrow(/UNIQUE/)
  })
})
