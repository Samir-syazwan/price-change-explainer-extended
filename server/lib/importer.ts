// The legacy link (PR-9): import items, suppliers, BOMs and cost data from the exported files, read only.
// Can be run again at any time: the legacy tables are replaced in one transaction; submissions, accounts and the
// audit trail are never touched. A supplier or item the files mention but SAP does not know is reported, not dropped
// silently. After loading, every product is re-costed and compared with SAP's costed BOM (the proof that the
// re-costing rule is right, before any submission is applied).
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import Decimal from 'decimal.js'
import { audit, type Actor } from './audit.ts'
import { type CostingData, productCost, ROUNDING } from './costing.ts'
import { all, db, now, tx } from './db.ts'
import { readOldBom, readPriceList, type OldBom, type PriceListRow } from './excel.ts'
import { IssueLog } from './issues.ts'
import * as sap from './sap.ts'
import { SupplierMatcher } from './suppliers.ts'

export const SAP_FILES = {
  bom: 'SAP_EXPORT_BOM.csv',
  costed: 'SAP_EXPORT_COSTED_BOM.csv',
  conditions: 'SAP_EXPORT_PRICE_CONDITIONS.csv',
  materials: 'SE16_MARA.txt',
  vendors: 'SE16_LFA1.txt',
  fx: 'SE16_TCURR.txt',
} as const

/** What a folder holds, in plain words (setup pop-up and administration page). */
export function checkExportFolder(dir: string): { ok: boolean, message: string } {
  if (!dir || !existsSync(dir) || !statSync(dir).isDirectory()) return { ok: false, message: 'This folder does not exist.' }
  const missing = Object.values(SAP_FILES).filter(f => !existsSync(join(dir, f)))
  if (missing.length === Object.keys(SAP_FILES).length) return { ok: false, message: 'No SAP export files found here (SAP_EXPORT_*.csv, SE16_*.txt).' }
  if (missing.length) return { ok: false, message: `Missing: ${missing.join(', ')}` }
  return { ok: true, message: 'Found all 6 SAP export files.' }
}

export function checkCompanyFolder(dir: string): { ok: boolean, message: string } {
  if (!dir || !existsSync(dir) || !statSync(dir).isDirectory()) return { ok: false, message: 'This folder does not exist.' }
  const pl = join(dir, 'price_lists')
  const ob = join(dir, 'Old Product Bom')
  const n = (d: string) => existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.xlsx') && !f.startsWith('~$')).length : 0
  if (!n(pl) || !n(ob)) return { ok: false, message: 'Expected the folders "price_lists" and "Old Product Bom" with .xlsx files.' }
  return { ok: true, message: `Found ${n(pl)} price lists and ${n(ob)} old product BOM sheets.` }
}

export interface ImportResult {
  runId: number
  ok: boolean
  summary: Record<string, unknown>
  issues: IssueLog
}

/** SAP knows whether a supplier quotes an item per 1, 100 or 1000; some price list layouts have no 'per' column. */
function fillPer(rows: PriceListRow[], conditions: sap.SapPrice[], issues: IssueLog): void {
  const common = (pers: number[]) => {
    const counts = new Map<number, number>()
    for (const p of pers) counts.set(p, (counts.get(p) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  }
  for (const r of rows) {
    if (r.per) continue
    const pair = common(conditions.filter(c => c.item_id === r.item_id && c.vendor_id === r.vendor_id).map(c => c.per))
    const item = common(conditions.filter(c => c.item_id === r.item_id).map(c => c.per))
    r.per = pair ?? item ?? 1
    if (!pair && item) issues.add('info', r.source.split(',')[0]!, null, null, `'per' taken from another supplier of item ${r.item_id} in SAP`)
    if (!pair && !item) issues.add('warning', r.source.split(',')[0]!, null, null, `no 'per' in file or SAP for item ${r.item_id}: assumed 1`)
  }
}

export async function runImport(exportsDir: string, companyDir: string, actor: Actor): Promise<ImportResult> {
  const conn = db()
  const issues = new IssueLog()
  const started = now()
  const runId = Number(conn.prepare('INSERT INTO import_runs (started_at, started_by, exports_dir, company_dir) VALUES (?, ?, ?, ?)')
    .run(started, actor.username, exportsDir, companyDir).lastInsertRowid)
  const finish = (ok: boolean, summary: Record<string, unknown>) => {
    tx(conn, () => {
      conn.prepare('UPDATE import_runs SET finished_at = ?, ok = ?, summary = ? WHERE id = ?').run(now(), ok ? 1 : 0, JSON.stringify(summary), runId)
      const ins = conn.prepare('INSERT INTO import_issues (run_id, severity, file, sheet, row, message) VALUES (?, ?, ?, ?, ?, ?)')
      for (const i of issues.items) ins.run(runId, i.severity, i.file, i.sheet, i.row, i.message)
      audit({ actor, action: ok ? 'import_completed' : 'import_failed', entity: 'import_run', entityId: runId, newValue: summary }, conn)
    })
    return { runId, ok, summary, issues }
  }

  const e = checkExportFolder(exportsDir)
  const c = checkCompanyFolder(companyDir)
  if (!e.ok || !c.ok) {
    if (!e.ok) issues.add('error', exportsDir, null, null, e.message)
    if (!c.ok) issues.add('error', companyDir, null, null, c.message)
    return finish(false, { message: 'Import stopped: folder check failed. Nothing was changed.' })
  }

  let read
  try {
    const p = (f: string) => join(exportsDir, f)
    const vendors = sap.cleanVendors(p(SAP_FILES.vendors), issues)
    const matcher = new SupplierMatcher(vendors)
    const costed = sap.cleanCostedBom(p(SAP_FILES.costed), issues)
    read = {
      vendors, matcher, costed,
      costingDate: sap.sapCostingDate(p(SAP_FILES.costed)),
      bom: sap.cleanBom(p(SAP_FILES.bom), issues),
      conditions: sap.cleanPriceConditions(p(SAP_FILES.conditions), issues),
      materials: sap.cleanMaterials(p(SAP_FILES.materials), issues),
      fx: sap.cleanFxRates(p(SAP_FILES.fx), issues),
      priceRows: [] as PriceListRow[],
      oldBoms: [] as OldBom[],
    }
    const files = (d: string) => readdirSync(d).filter(f => f.toLowerCase().endsWith('.xlsx') && !f.startsWith('~$')).sort()
    for (const f of files(join(companyDir, 'price_lists'))) {
      try {
        read.priceRows.push(...await readPriceList(join(companyDir, 'price_lists', f), matcher, issues))
      }
      catch (err) {
        issues.add('error', f, null, null, `could not read workbook: ${(err as Error).message}`)
      }
    }
    for (const f of files(join(companyDir, 'Old Product Bom'))) {
      try {
        const b = await readOldBom(join(companyDir, 'Old Product Bom', f), matcher, issues)
        if (b) read.oldBoms.push(b)
      }
      catch (err) {
        issues.add('error', f, null, null, `could not read workbook: ${(err as Error).message}`)
      }
    }
  }
  catch (err) {
    issues.add('error', exportsDir, null, null, `could not read the files: ${(err as Error).message}`)
    return finish(false, { message: 'Import stopped while reading. Nothing was changed.' })
  }
  if (!read.costingDate) {
    issues.add('error', SAP_FILES.costed, null, 2, 'no "Costing date" in the report header')
    return finish(false, { message: 'Import stopped: SAP costing date not found. Nothing was changed.' })
  }
  const costingDate = read.costingDate

  // Items and suppliers SAP does not know are flagged, not dropped silently.
  const knownItems = new Set(read.materials.map(m => m.item_id))
  const knownVendors = new Set(read.vendors.map(v => v.vendor_id))
  for (const b of read.bom) if (!knownItems.has(b.item_id)) issues.add('warning', SAP_FILES.bom, null, null, `item ${b.item_id} is not in SE16_MARA`)
  for (const c of read.conditions) if (!knownVendors.has(c.vendor_id)) issues.add('warning', SAP_FILES.conditions, null, null, `vendor ${c.vendor_id} is not in SE16_LFA1`)

  fillPer(read.priceRows, read.conditions, issues)
  const usable = read.priceRows.filter(r => r.vendor_id && r.price && r.currency)
  const current = usable.filter(r => r.effective_date <= costingDate)
  const quotes = usable.length - current.length
  if (quotes) issues.add('info', 'price_lists', null, null, `${quotes} quotes dated after SAP's costing date ${costingDate} were not imported as prices (suppliers submit them through the page)`)

  // Excel vs SAP, for every price list price up to the costing date
  const conflictOf = (r: PriceListRow, prev: string | undefined): { sap: string | null, problem: string | null } => {
    const inForce = read.conditions.find(c => c.item_id === r.item_id && c.vendor_id === r.vendor_id && c.valid_from <= r.effective_date && r.effective_date <= c.valid_to)
    if (!inForce) return { sap: null, problem: prev === r.price ? null : 'price in Excel has no SAP price condition on that date' }
    if (inForce.per !== r.per) return { sap: inForce.price, problem: `price per ${r.per} in Excel but per ${inForce.per} in SAP` }
    if (new Decimal(inForce.price).minus(r.price!).abs().gt(ROUNDING)) {
      return { sap: inForce.price, problem: inForce.valid_from === r.effective_date ? 'Excel and SAP show different prices' : 'price change in Excel was never entered in SAP' }
    }
    return { sap: inForce.price, problem: null }
  }

  const summary: Record<string, unknown> = { costing_date: costingDate }
  tx(conn, () => {
    for (const t of ['bom_lines', 'products', 'items', 'vendors', 'sap_prices', 'legacy_prices', 'fx_rates', 'old_fx_rates', 'old_supplier_prices']) {
      conn.exec(`DELETE FROM ${t}`)
    }
    const insV = conn.prepare('INSERT INTO vendors (vendor_id, name, country, currency, source) VALUES (?, ?, ?, ?, ?)')
    for (const v of read.vendors) insV.run(v.vendor_id, v.name, v.country, v.currency, v.source)
    const insI = conn.prepare('INSERT OR REPLACE INTO items (item_id, description, material_group, uom, source) VALUES (?, ?, ?, ?, ?)')
    for (const m of read.materials) insI.run(m.item_id, m.description, m.group, m.uom, m.source)

    const insP = conn.prepare(`INSERT INTO products (product_id, description, sap_material_cost, sap_costing_date, old_material_cost, old_costing_date, old_source)
                               VALUES (?, ?, ?, ?, ?, ?, ?)`)
    const productIds = [...new Set(read.bom.map(b => b.product_id))]
    for (const pid of productIds) {
      const total = read.costed.totals.find(t => t.product_id === pid)
      const old = read.oldBoms.find(o => o.product_id === pid)
      if (!total) issues.add('warning', SAP_FILES.costed, null, null, `product ${pid} has no costed BOM total`)
      if (!old) issues.add('warning', 'Old Product Bom', null, null, `product ${pid} has no old BOM sheet: no comparison with last year`)
      insP.run(pid, read.bom.find(b => b.product_id === pid)!.product_desc, total?.material_cost ?? null, costingDate,
        old?.total_material_cost ?? null, old?.costing_date ?? null, old?.source ?? null)
    }
    const insL = conn.prepare(`INSERT INTO bom_lines (product_id, item_no, item_id, qty, sap_unit_cost, sap_value, old_unit_cost, old_ext_cost, source)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const b of read.bom) {
      const cr = read.costed.rows.find(r => r.product_id === b.product_id && r.item_no === b.item_no)
      const ol = read.oldBoms.find(o => o.product_id === b.product_id)?.lines.find(l => l.item_id === b.item_id)
      insL.run(b.product_id, b.item_no, b.item_id, b.qty, cr?.unit_cost ?? null, cr?.value ?? null, ol?.unit_cost ?? null, ol?.ext_cost ?? null, b.source)
    }
    const insS = conn.prepare('INSERT INTO sap_prices (item_id, vendor_id, price, currency, per, valid_from, valid_to, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    for (const p of read.conditions) insS.run(p.item_id, p.vendor_id, p.price, p.currency, p.per, p.valid_from, p.valid_to, p.source)
    const insX = conn.prepare('INSERT INTO fx_rates (currency, valid_from, rate, source) VALUES (?, ?, ?, ?)')
    for (const f of read.fx) insX.run(f.currency, f.valid_from, f.rate, f.source)

    const insLP = conn.prepare(`INSERT INTO legacy_prices (item_id, vendor_id, price, currency, per, effective_date, reason, sap_price, conflict, source)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    const sorted = [...current].sort((a, b) => `${a.item_id}${a.vendor_id}${a.effective_date}`.localeCompare(`${b.item_id}${b.vendor_id}${b.effective_date}`))
    const prev = new Map<string, string>()
    let conflicts = 0
    for (const r of sorted) {
      const key = `${r.item_id}/${r.vendor_id}`
      const cf = conflictOf(r, prev.get(key))
      prev.set(key, r.price!)
      if (cf.problem) {
        conflicts++
        issues.add('warning', r.source.split(',')[0]!, null, null, `${cf.problem}: Excel ${r.currency} ${r.price}/${r.per}, SAP ${cf.sap ?? 'none'} (${r.supplier_raw}, ${r.effective_date})`)
      }
      insLP.run(r.item_id, r.vendor_id, r.price, r.currency, r.per, r.effective_date, r.reason, cf.sap, cf.problem, r.source)
    }
    const insOF = conn.prepare('INSERT OR REPLACE INTO old_fx_rates (product_id, currency, valid_from, rate, source) VALUES (?, ?, ?, ?, ?)')
    const insOS = conn.prepare('INSERT INTO old_supplier_prices (product_id, item_id, vendor_id, supplier, price, currency, per, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    for (const o of read.oldBoms) {
      for (const f of o.fx) insOF.run(o.product_id, f.currency, f.valid_from ?? o.costing_date ?? '', f.rate, f.source)
      for (const s of o.suppliers) insOS.run(o.product_id, s.item_id, s.vendor_id, s.supplier, s.price, s.currency, s.per, s.source)
    }
    summary.counts = { products: productIds.length, bom_lines: read.bom.length, items: read.materials.length, vendors: read.vendors.length,
      sap_price_conditions: read.conditions.length, price_list_prices: current.length, excel_sap_conflicts: conflicts,
      old_bom_sheets: read.oldBoms.length, exchange_rates: read.fx.length }
  })

  summary.recosting_check = recostingCheck()
  markInSap(actor)
  const ok = issues.count('error') === 0
  summary.message = ok ? 'Import completed.' : 'Import completed with errors: see the issues.'
  return finish(ok, summary)
}

export function loadCostingData(): CostingData {
  return {
    sapPrices: all('SELECT item_id, vendor_id, price, currency, per, valid_from, valid_to, source FROM sap_prices'),
    legacyPrices: all('SELECT id, item_id, vendor_id, price, currency, per, effective_date, reason, source FROM legacy_prices'),
    fx: all('SELECT currency, valid_from, rate, source FROM fx_rates'),
    approved: all(`SELECT s.id, s.vendor_id, s.item_id, s.price, s.currency, s.per, s.effective_date, s.reason, s.submitted_at, s.decided_at, v.name AS vendor_name
                   FROM submissions s LEFT JOIN vendors v ON v.vendor_id = s.vendor_id WHERE s.status = 'approved'`),
  }
}

/** Re-cost every product on SAP's costing date WITHOUT submissions and compare with SAP's costed BOM. */
export function recostingCheck() {
  const data = { ...loadCostingData(), approved: [] }
  const products = all<{ product_id: string, sap_material_cost: string | null, sap_costing_date: string }>('SELECT product_id, sap_material_cost, sap_costing_date FROM products ORDER BY product_id')
  let exactLines = 0
  let lines = 0
  const differences: { product_id: string, item_id?: string, sap: string | null, ours: string | null }[] = []
  let exactProducts = 0
  for (const p of products) {
    const bom = all<{ item_no: string, item_id: string, qty: string, sap_unit_cost: string | null }>(
      'SELECT item_no, item_id, qty, sap_unit_cost FROM bom_lines WHERE product_id = ? ORDER BY item_no', p.product_id)
    const cost = productCost(data, bom, p.sap_costing_date, false)
    for (const [i, l] of cost.lines.entries()) {
      lines++
      const sapUnit = bom[i]!.sap_unit_cost
      if (sapUnit && l.unit_cost && new Decimal(sapUnit).minus(l.unit_cost).abs().lte('0.00001')) exactLines++
      else differences.push({ product_id: p.product_id, item_id: l.item_id, sap: sapUnit, ours: l.unit_cost })
    }
    if (p.sap_material_cost && new Decimal(p.sap_material_cost).minus(cost.material_cost).abs().lte('0.0001')) exactProducts++
    else differences.push({ product_id: p.product_id, sap: p.sap_material_cost, ours: cost.material_cost })
  }
  return { products: products.length, products_exact: exactProducts, lines, lines_exact: exactLines, differences }
}

/** Approved and exported submissions whose price now appears in SAP's export are marked "in SAP". */
function markInSap(actor: Actor): void {
  const conn = db()
  const waiting = all<{ id: number, item_id: string, vendor_id: string, price: string, per: number, effective_date: string }>(
    `SELECT id, item_id, vendor_id, price, per, effective_date FROM submissions WHERE status = 'approved' AND exported_at IS NOT NULL AND in_sap_at IS NULL`)
  for (const s of waiting) {
    const hit = all<{ price: string, per: number }>('SELECT price, per FROM sap_prices WHERE item_id = ? AND vendor_id = ? AND valid_from = ?', s.item_id, s.vendor_id, s.effective_date)
      .find(c => c.per === s.per && new Decimal(c.price).minus(s.price).abs().lte(ROUNDING))
    if (hit) {
      tx(conn, () => {
        conn.prepare('UPDATE submissions SET in_sap_at = ? WHERE id = ?').run(now(), s.id)
        audit({ actor, action: 'submission_in_sap', entity: 'submission', entityId: s.id, newValue: { sap_price: hit.price } }, conn)
      })
    }
  }
}
