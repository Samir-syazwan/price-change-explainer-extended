// Read the company's Excel files (read only): the item manager's price lists and last year's Old Product BOM sheets.
// Formulas are never run: only the stored value of each cell is read.
import { basename } from 'node:path'
import Decimal from 'decimal.js'
import ExcelJS from 'exceljs'
import type { IssueLog } from './issues.ts'
import { checkFile, cleanText, parseExcelDate, parsePer, parsePrice } from './parsing.ts'
import type { SupplierMatcher } from './suppliers.ts'

type Cell = ExcelJS.Cell

/** The stored value of a cell: rich text, formula results and hyperlinks become plain values. */
export function cellValue(cell: Cell | undefined): unknown {
  // A merged block holds its value in the first (master) cell only, as Excel shows it: the other cells are empty.
  if (cell?.isMerged && cell.master.address !== cell.address) return null
  const v = cell?.value
  if (v === null || v === undefined) return null
  if (v instanceof Date || typeof v !== 'object') return v
  if ('richText' in v) return v.richText.map(p => p.text).join('')
  if ('result' in v) return v.result ?? null
  if ('text' in v) return v.text
  if ('error' in v) return null
  return null
}

async function openWorkbook(path: string): Promise<ExcelJS.Workbook> {
  checkFile(path)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path)
  return wb
}

// ---------------- price lists ----------------

// Column name in the file (lower case) -> standard field. Covers the 4 layouts found; a new layout with familiar
// names needs no code change.
const COLUMN_MAP: Record<string, string> = {
  'no.': 'line_no',
  'date': 'effective_date', 'eff. date': 'effective_date', 'effective': 'effective_date',
  'vendor': 'supplier', 'supplier': 'supplier', 'supplier name': 'supplier',
  'local/os': 'origin', 'origin': 'origin',
  'curr': 'currency', 'cur': 'currency', 'ccy': 'currency',
  'per': 'per', 'uom qty': 'per',
  'before': 'old_price', 'old price': 'old_price',
  'after': 'price', 'price': 'price', 'new price': 'price', 'unit price': 'price',
  'chg': 'chg_pct', '%': 'chg_pct', 'chg %': 'chg_pct',
  'remarks': 'reason', 'why': 'reason', 'reason (supplier)': 'reason', 'supplier remarks': 'reason',
  'date rec\'d': 'received', 'recv': 'received',
}
const REQUIRED = ['effective_date', 'supplier', 'currency', 'price']

const BLANK = new Set(['', '-', '--', 'n/a', 'na', 'nil', 'none'])
const PENDING = ['tbc', 'to revert', 'chasing', 'no reply', 'awaiting', 'pending']
const VAGUE = new Set(['price up', 'increase', 'price increase', 'supplier said cost up', 'cost up', 'general cost increase',
  'price revision', 'adjustment', 'annual price review', 'price revision for next year', 'annual increment',
  'yearly adjustment', 'cost up across the board', 'see email', 'price down', 'new price', 'revised price',
  'price adjustment', 'cost increase', 'price change', 'updated price'])

export type ReasonStatus = 'blank' | 'pending' | 'unsure' | 'vague' | 'stated'

/** How a reason reads, by simple rules (no AI): a blank or vague reason is reported as such, never filled in. */
export function classifyReason(reason: string | null | undefined): ReasonStatus {
  const t = (reason ?? '').trim().toLowerCase().replace(/[.!\s]+$/, '')
  if (BLANK.has(t)) return 'blank'
  if (PENDING.some(p => t.includes(p))) return 'pending'
  if (t.includes('?')) return 'unsure'
  if (VAGUE.has(t)) return 'vague'
  return 'stated'
}

export interface PriceListRow {
  item_id: string
  effective_date: string
  supplier_raw: string | null
  vendor_id: string | null
  currency: string | null
  per: number | null
  price: string | null
  reason: string | null
  no_reply_yet: boolean
  source: string
}

function findHeader(ws: ExcelJS.Worksheet, map: Record<string, string>, required: string[], maxRow: number) {
  for (let r = 1; r <= Math.min(maxRow, ws.rowCount); r++) {
    const row = ws.getRow(r)
    const cols: Record<number, string> = {}
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      const name = cleanText(cellValue(cell))?.toLowerCase()
      if (name && map[name]) cols[c] = map[name]!
    })
    if (required.every(f => Object.values(cols).includes(f))) return { headerRow: r, cols }
  }
  return null
}

export async function readPriceList(path: string, matcher: SupplierMatcher, issues: IssueLog): Promise<PriceListRow[]> {
  const file = basename(path)
  const wb = await openWorkbook(path)
  let itemId = /^PriceList_(\d+)_/.exec(file)?.[1] ?? null
  const rows: PriceListRow[] = []
  for (const ws of wb.worksheets) {
    if (ws.state !== 'visible') {
      issues.add('warning', file, ws.name, null, 'hidden sheet skipped')
      continue
    }
    const found = findHeader(ws, COLUMN_MAP, REQUIRED, 10)
    if (!found) continue
    const { headerRow, cols } = found
    for (let r = 1; r <= 5 && !itemId; r++) {
      ws.getRow(r).eachCell((cell) => {
        itemId ??= /\b(1\d{5})\b/.exec(String(cellValue(cell) ?? ''))?.[1] ?? null
      })
    }
    if (!itemId) {
      issues.add('error', file, ws.name, null, 'no item number in the file name or the sheet')
      continue
    }
    const supplierCol = Number(Object.entries(cols).find(([, f]) => f === 'supplier')![0])
    let lastSupplier: string | null = null
    for (let r = headerRow + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r)
      const v: Record<string, unknown> = {}
      for (const [c, field] of Object.entries(cols)) v[field] = cellValue(row.getCell(Number(c)))
      const first = cleanText(cellValue(row.getCell(1)))
      if (Object.values(v).every(x => cleanText(x) === null)) continue      // empty row
      if (first?.startsWith('---')) continue                                 // '--- 2026 ---' divider
      // Layout C writes the supplier once in a merged cell: carry it down, but only inside a merged block.
      let supplier = cleanText(v.supplier)
      const sc = row.getCell(supplierCol)
      if (!supplier && lastSupplier && sc.isMerged && sc.master.address !== sc.address) supplier = lastSupplier
      else if (!supplier) issues.add('warning', file, ws.name, r, 'no supplier on this row: kept, flagged')
      lastSupplier = supplier
      const eff = parseExcelDate(v.effective_date)
      if (!eff) {
        issues.add('error', file, ws.name, r, `unreadable date '${String(v.effective_date)}': row skipped`)
        continue
      }
      const currency = cleanText(v.currency)?.toUpperCase() ?? null
      const [price, priceCcy] = parsePrice(v.price)
      if (priceCcy && currency && priceCcy !== currency) issues.add('info', file, ws.name, r, `price cell says ${priceCcy} but currency column says ${currency}`)
      const match = matcher.match(supplier)
      if (!match.vendorId && supplier) issues.add('warning', file, ws.name, r, `supplier '${supplier}' not found in SAP vendors (${match.how}): kept, flagged`)
      let noReply = false
      row.eachCell((cell) => {
        const fill = cell.fill as { type?: string, fgColor?: { argb?: string } } | undefined
        if (fill?.type === 'pattern' && fill.fgColor?.argb?.toUpperCase().endsWith('FFF2CC')) noReply = true
      })
      rows.push({ item_id: itemId, effective_date: eff, supplier_raw: supplier, vendor_id: match.vendorId, currency,
        per: parsePer(v.per), price, reason: cleanText(v.reason), no_reply_yet: noReply, source: `${file}, sheet '${ws.name}', row ${r}` })
    }
  }
  if (!rows.length) issues.add('error', file, null, null, 'no price table found in this workbook')
  return rows
}

// ---------------- old product BOM sheets ----------------

const OLD_COLUMNS: Record<string, string> = {
  'item': 'item_no', 'part no': 'part_id', 'part description': 'description', 'qty': 'qty', 'uom': 'uom',
  'supplier': 'supplier', 'origin': 'origin', 'cur': 'currency', 'price': 'price', 'per': 'per',
  'myr / unit': 'myr_per_unit', 'unit cost (avg)': 'unit_cost_avg', 'ext. cost': 'ext_cost',
}

export interface OldBom {
  product_id: string
  description: string | null
  costing_date: string | null
  total_material_cost: string | null
  source: string
  lines: { item_no: string | null, item_id: string, qty: string | null, unit_cost: string | null, ext_cost: string | null, source: string }[]
  suppliers: { item_id: string, supplier: string, vendor_id: string | null, currency: string | null, price: string | null, per: number | null, myr_per_unit: string | null, source: string }[]
  fx: { currency: string, rate: string, valid_from: string | null, source: string }[]
}

function labelValue(ws: ExcelJS.Worksheet, label: string, maxRow: number): unknown {
  for (let r = 1; r <= maxRow; r++) {
    const cells: unknown[] = []
    ws.getRow(r).eachCell({ includeEmpty: false }, c => cells.push(cellValue(c)))
    const i = cells.findIndex(c => cleanText(c)?.toLowerCase().startsWith(label.toLowerCase()))
    const value = i >= 0 ? cells.slice(i + 1).find(c => c !== null && c !== undefined) : undefined
    if (value !== undefined) return value
  }
  return null
}

const num = (v: unknown) => parsePrice(v)[0]

export async function readOldBom(path: string, matcher: SupplierMatcher, issues: IssueLog): Promise<OldBom | null> {
  const file = basename(path)
  const wb = await openWorkbook(path)
  const fromName = /^OldBOM_FY\d{4}_(\d+)_/.exec(file)?.[1] ?? null
  const ws = wb.worksheets.find(w => w.name.toLowerCase().startsWith('costing')) ?? wb.worksheets[0]
  if (!ws) return null
  const found = findHeader(ws, OLD_COLUMNS, ['part_id', 'supplier', 'price'], 15)
  if (!found) {
    issues.add('error', file, ws.name, null, 'no costing table header found')
    return null
  }
  const { headerRow, cols } = found
  let productId = cleanText(labelValue(ws, 'Product', headerRow))
  if (productId && fromName && productId !== fromName) issues.add('warning', file, ws.name, 2, `file name says product ${fromName} but the sheet says ${productId}`)
  productId ??= fromName
  if (!productId) return null
  let description: string | null = null
  for (let r = 1; r < headerRow; r++) {
    const texts: string[] = []
    ws.getRow(r).eachCell({ includeEmpty: false }, (c) => {
      const t = cleanText(cellValue(c))
      if (t) texts.push(t)
    })
    if (texts[0] === 'Product' && texts.length >= 3) description = texts[2]!
  }
  const out: OldBom = { product_id: productId, description, costing_date: parseExcelDate(labelValue(ws, 'Costing date', headerRow)),
    total_material_cost: null, source: `${file}, sheet '${ws.name}'`, lines: [], suppliers: [], fx: [] }
  let current: OldBom['lines'][number] | null = null
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const v: Record<string, unknown> = {}
    for (const [c, field] of Object.entries(cols)) v[field] = cellValue(row.getCell(Number(c)))
    const first = cleanText(cellValue(row.getCell(1)))
    const part = cleanText(v.part_id)
    const supplier = cleanText(v.supplier)
    if (first && !part && !supplier) {
      if (first.toLowerCase().startsWith('total material cost')) out.total_material_cost = num(v.ext_cost)
      continue
    }
    if (part) {
      current = { item_no: cleanText(v.item_no), item_id: part, qty: num(v.qty), unit_cost: num(v.unit_cost_avg), ext_cost: num(v.ext_cost),
        source: `${file}, sheet '${ws.name}', row ${r}` }
      out.lines.push(current)
    }
    if (supplier && current) {
      const m = matcher.match(supplier)
      if (!m.vendorId) issues.add('warning', file, ws.name, r, `supplier '${supplier}' not found in SAP vendors (${m.how}): kept, flagged`)
      out.suppliers.push({ item_id: current.item_id, supplier, vendor_id: m.vendorId, currency: cleanText(v.currency)?.toUpperCase() ?? null,
        price: num(v.price), per: parsePer(v.per), myr_per_unit: num(v.myr_per_unit), source: `${file}, sheet '${ws.name}', row ${r}` })
    }
  }
  const fxWs = wb.worksheets.find(w => w.name.toLowerCase().includes('fx'))
  if (fxWs) {
    for (let r = 1; r <= fxWs.rowCount; r++) {
      const row = fxWs.getRow(r)
      const cur = cleanText(cellValue(row.getCell(1)))
      const rate = num(cellValue(row.getCell(2)))
      if (cur && /^[A-Z]{3}$/.test(cur) && rate) {
        out.fx.push({ currency: cur, rate, valid_from: parseExcelDate(cellValue(row.getCell(3))), source: `${file}, sheet '${fxWs.name}', row ${r}` })
      }
    }
  }
  checkOldBom(out, file, ws.name, issues)
  return out
}

/** Re-do the sheet's own arithmetic and report anything that does not add up. */
function checkOldBom(b: OldBom, file: string, sheet: string, issues: IssueLog): void {
  const rates: Record<string, string> = { MYR: '1' }
  for (const f of b.fx) rates[f.currency] = f.rate
  for (const line of b.lines) {
    const mine = b.suppliers.filter(s => s.item_id === line.item_id && s.myr_per_unit)
    if (mine.length && line.unit_cost) {
      const avg = mine.reduce((a, s) => a.plus(s.myr_per_unit!), new Decimal(0)).div(mine.length)
      if (avg.minus(line.unit_cost).abs().gt('0.0002')) issues.add('warning', file, sheet, null, `item ${line.item_id}: average of suppliers ${avg.toFixed(5)} but sheet shows ${line.unit_cost}`)
    }
  }
  if (!b.total_material_cost) issues.add('error', file, sheet, null, 'TOTAL MATERIAL COST not found')
}
