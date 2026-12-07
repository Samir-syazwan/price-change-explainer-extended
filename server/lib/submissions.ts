// The submission workflow (PR-8): pending -> approved / rejected (with a reason) -> takes effect on its date.
// A supplier only ever sees and changes its own submissions: every query is filtered by its vendor number here,
// on the server.
import Decimal from 'decimal.js'
import { audit, type Actor } from './audit.ts'
import { supplierPrice } from './costing.ts'
import { all, db, get, now, run, todayMY, tx } from './db.ts'
import { classifyReason } from './excel.ts'
import { loadCostingData } from './importer.ts'
import { safeCsvCell } from './parsing.ts'
import { numberSetting } from './settings.ts'
import type { SubmissionInput } from '../../shared/schemas.ts'

export class WorkflowError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Items this supplier supplies, as SAP knows it, with the price that applies today. */
export function supplierItems(vendorId: string) {
  const data = loadCostingData()
  const today = todayMY()
  const items = all<{ item_id: string, description: string, uom: string }>(
    `SELECT DISTINCT i.item_id, i.description, i.uom FROM sap_prices p JOIN items i ON i.item_id = p.item_id
     WHERE p.vendor_id = ? ORDER BY i.description`, vendorId)
  return items.map((i) => {
    // SAP's last condition decides whether the supplier is still in this item; the current price is its latest.
    const lastSap = all<{ valid_from: string }>('SELECT valid_from FROM sap_prices WHERE item_id = ? AND vendor_id = ? ORDER BY valid_from DESC LIMIT 1', i.item_id, vendorId)[0]
    const on = lastSap && lastSap.valid_from > today ? lastSap.valid_from : today
    const p = supplierPrice(data, i.item_id, vendorId, on, true)
    return { ...i, current: p ? { price: p.price, currency: p.currency, per: p.per, effective_date: p.effective_date, source: p.source.type } : null }
  })
}

export function currencies(): string[] {
  return ['MYR', ...all<{ currency: string }>('SELECT DISTINCT currency FROM fx_rates ORDER BY currency').map(r => r.currency)]
}

export function createSubmission(input: SubmissionInput, user: { id: number, username: string, vendor_id: string | null }, requestId?: string) {
  if (!user.vendor_id) throw new WorkflowError(403, 'Only supplier accounts can submit prices.')
  const vendorId = user.vendor_id
  const supplies = get('SELECT 1 FROM sap_prices WHERE item_id = ? AND vendor_id = ? LIMIT 1', input.item_id, vendorId)
  if (!supplies) throw new WorkflowError(403, 'You can only submit prices for items you supply.')
  if (!currencies().includes(input.currency)) throw new WorkflowError(400, `Currency ${input.currency} has no exchange rate in SAP: choose another.`)
  const today = todayMY()
  const maxDate = new Date(Date.now() + numberSetting('MAX_DAYS_AHEAD', 550) * 86400_000).toISOString().slice(0, 10)
  if (input.effective_date < today) throw new WorkflowError(400, 'The effective date cannot be in the past.')
  if (input.effective_date > maxDate) throw new WorkflowError(400, `The effective date must be before ${maxDate}.`)

  // Compare with the latest price that would apply on that date (in the same currency, per unit).
  const prev = supplierPrice(loadCostingData(), input.item_id, vendorId, input.effective_date, true)
    ?? supplierPrice(loadCostingData(), input.item_id, vendorId, today, true)
  const flags: string[] = []
  let changePct: string | null = null
  let previousPrice: string | null = null
  if (prev) {
    previousPrice = new Decimal(prev.price).div(prev.per).toString()
    if (prev.currency !== input.currency) flags.push(`currency changes from ${prev.currency} to ${input.currency}`)
    else {
      const oldUnit = new Decimal(prev.price).div(prev.per)
      const newUnit = new Decimal(input.price).div(input.per)
      const pct = newUnit.minus(oldUnit).div(oldUnit).mul(100)
      changePct = pct.toDecimalPlaces(2).toString()
      const limit = numberSetting('LARGE_CHANGE_PCT', 30)
      if (pct.abs().gt(limit)) flags.push(`change of ${pct.toFixed(1)}% is more than the ${limit}% limit`)
    }
  }
  else flags.push('no current price to compare with')
  const status = classifyReason(input.reason)
  if (status !== 'stated') flags.push(`reason looks ${status}: ask the supplier for the cause`)

  return tx(db(), () => {
    const dup = get('SELECT id FROM submissions WHERE vendor_id = ? AND item_id = ? AND effective_date = ? AND status = \'pending\'', vendorId, input.item_id, input.effective_date)
    if (dup) throw new WorkflowError(409, 'You already have a pending price for this item and date. Withdraw it first, or wait for the decision.')
    const id = Number(run(`INSERT INTO submissions (vendor_id, item_id, price, currency, per, effective_date, reason, previous_price, change_pct, flagged, flag_note, submitted_by, submitted_at)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    vendorId, input.item_id, new Decimal(input.price).toString(), input.currency, input.per, input.effective_date, input.reason,
    previousPrice, changePct, flags.length ? 1 : 0, flags.join('; ') || null, user.id, now()).lastInsertRowid)
    audit({ actor: user, action: 'submission_created', entity: 'submission', entityId: id,
      oldValue: prev ? { price: prev.price, currency: prev.currency, per: prev.per } : null,
      newValue: { item_id: input.item_id, price: input.price, currency: input.currency, per: input.per, effective_date: input.effective_date },
      reason: input.reason, requestId })
    return { id, flagged: flags.length > 0, flags }
  })
}

const SUBMISSION_COLUMNS = `s.id, s.vendor_id, v.name AS vendor_name, s.item_id, i.description AS item_description, s.price, s.currency, s.per,
  s.effective_date, s.reason, s.previous_price, s.change_pct, s.flagged, s.flag_note, s.status, s.submitted_at, su.display_name AS submitted_by,
  s.decided_at, du.display_name AS decided_by, s.decision_reason, s.exported_at, s.in_sap_at`
const SUBMISSION_FROM = `FROM submissions s LEFT JOIN vendors v ON v.vendor_id = s.vendor_id LEFT JOIN items i ON i.item_id = s.item_id
  LEFT JOIN users su ON su.id = s.submitted_by LEFT JOIN users du ON du.id = s.decided_by`

export function listSubmissions(filter: { vendorId?: string, status?: string }) {
  const where: string[] = []
  const params: unknown[] = []
  if (filter.vendorId) {
    where.push('s.vendor_id = ?')
    params.push(filter.vendorId)
  }
  if (filter.status) {
    where.push('s.status = ?')
    params.push(filter.status)
  }
  return all(`SELECT ${SUBMISSION_COLUMNS} ${SUBMISSION_FROM} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
              ORDER BY s.submitted_at DESC, s.id DESC LIMIT 500`, ...params)
}

export function decide(id: number, decision: 'approve' | 'reject', note: string | undefined, actor: Actor, requestId?: string) {
  return tx(db(), () => {
    const s = get<{ status: string, vendor_id: string, item_id: string, price: string, currency: string, per: number, effective_date: string }>(
      'SELECT status, vendor_id, item_id, price, currency, per, effective_date FROM submissions WHERE id = ?', id)
    if (!s) throw new WorkflowError(404, 'Submission not found.')
    if (s.status !== 'pending') throw new WorkflowError(409, `This submission was already ${s.status}.`)
    const status = decision === 'approve' ? 'approved' : 'rejected'
    run('UPDATE submissions SET status = ?, decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ? AND status = \'pending\'',
      status, actor.id, now(), note || null, id)
    audit({ actor, action: `submission_${status}`, entity: 'submission', entityId: id, oldValue: { status: 'pending' },
      newValue: { status, price: s.price, currency: s.currency, per: s.per, effective_date: s.effective_date }, reason: note ?? null, requestId })
    if (status === 'approved') {
      audit({ actor, action: 'price_changed', entity: 'price', entityId: `${s.item_id}/${s.vendor_id}`,
        newValue: { price: s.price, currency: s.currency, per: s.per, effective_date: s.effective_date, submission_id: id }, reason: note ?? null, requestId })
    }
    return { id, status }
  })
}

export function withdraw(id: number, user: { id: number, username: string, vendor_id: string | null }, requestId?: string) {
  return tx(db(), () => {
    const s = get<{ status: string, vendor_id: string }>('SELECT status, vendor_id FROM submissions WHERE id = ?', id)
    // Another supplier's submission is reported as "not found": it does not exist for this user.
    if (!s || s.vendor_id !== user.vendor_id) throw new WorkflowError(404, 'Submission not found.')
    if (s.status !== 'pending') throw new WorkflowError(409, `Only a pending submission can be withdrawn (this one is ${s.status}).`)
    run('UPDATE submissions SET status = \'withdrawn\', decided_at = ? WHERE id = ?', now(), id)
    audit({ actor: user, action: 'submission_withdrawn', entity: 'submission', entityId: id, oldValue: { status: 'pending' }, newValue: { status: 'withdrawn' }, requestId })
    return { id, status: 'withdrawn' }
  })
}

/**
 * Approved prices not yet sent to SAP, as one CSV file for the item manager to enter in SAP (ME12 / info record
 * upload). SAP is never written to by this system. The file is kept so it can be downloaded again.
 */
export function createSapExport(actor: Actor & { id: number }, requestId?: string) {
  return tx(db(), () => {
    const rows = all<{ id: number, vendor_id: string, vendor_name: string | null, item_id: string, item_description: string | null, price: string, currency: string, per: number, effective_date: string, decided_by: string | null, decided_at: string }>(
      `SELECT s.id, s.vendor_id, v.name AS vendor_name, s.item_id, i.description AS item_description, s.price, s.currency, s.per, s.effective_date,
              du.username AS decided_by, s.decided_at
       FROM submissions s LEFT JOIN vendors v ON v.vendor_id = s.vendor_id LEFT JOIN items i ON i.item_id = s.item_id
       LEFT JOIN users du ON du.id = s.decided_by
       WHERE s.status = 'approved' AND s.exported_at IS NULL ORDER BY s.effective_date, s.vendor_id, s.item_id`)
    if (!rows.length) throw new WorkflowError(409, 'There are no approved prices waiting to be exported.')
    const header = ['Vendor', 'Vendor name', 'Material', 'Material description', 'Price', 'Currency', 'Per', 'Valid from', 'Submission', 'Approved by', 'Approved at']
    const lines = [header, ...rows.map(r => [r.vendor_id, r.vendor_name, r.item_id, r.item_description, r.price, r.currency, r.per,
      r.effective_date.split('-').reverse().join('.'), r.id, r.decided_by, r.decided_at])]
    const content = `${lines.map(l => l.map(safeCsvCell).join(',')).join('\r\n')}\r\n`
    const stamp = now()
    const fileName = `sap_price_upload_${stamp.slice(0, 19).replace(/[-:T]/g, '')}.csv`
    const id = Number(run('INSERT INTO sap_exports (created_at, created_by, file_name, rows, content) VALUES (?, ?, ?, ?, ?)',
      stamp, actor.id, fileName, rows.length, content).lastInsertRowid)
    for (const r of rows) run('UPDATE submissions SET exported_at = ?, export_id = ? WHERE id = ?', stamp, id, r.id)
    audit({ actor, action: 'sap_export_created', entity: 'sap_export', entityId: id, newValue: { file_name: fileName, rows: rows.length, submissions: rows.map(r => r.id) }, requestId })
    return { id, file_name: fileName, rows: rows.length }
  })
}

export function listSapExports() {
  return all(`SELECT e.id, e.created_at, u.display_name AS created_by, e.file_name, e.rows,
              (SELECT COUNT(*) FROM submissions s WHERE s.export_id = e.id AND s.in_sap_at IS NOT NULL) AS in_sap
              FROM sap_exports e LEFT JOIN users u ON u.id = e.created_by ORDER BY e.id DESC LIMIT 200`)
}
