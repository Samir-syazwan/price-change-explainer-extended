// Read the SAP export files (read only). The CSVs are printed reports: title lines and column headers repeat on
// every page, '*' lines are subtotals and '**' a grand total. Only data lines are kept; the control lines are used
// to prove that no data line was lost.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import Decimal from 'decimal.js'
import type { IssueLog } from './issues.ts'
import { checkFile, cleanText, parseInvertedDate, parseSapDate, parseSapNumber, stripZeros } from './parsing.ts'

type Line = { no: number, fields: string[] }

function readLines(path: string): string[] {
  checkFile(path)
  const raw = readFileSync(path)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(raw)
  }
  catch {
    text = new TextDecoder('windows-1252').decode(raw)
  }
  return text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
}

export function readSapList(path: string, issues: IssueLog): { header: string[], data: Line[], control: Line[] } {
  const lines = readLines(path)
  const file = basename(path)
  let header: string[] | null = null
  const data: Line[] = []
  const control: Line[] = []
  lines.forEach((line, i) => {
    const fields = line.split(';').map(f => f.trim())
    const first = fields[0] ?? ''
    if (!line.trim() || fields.every(f => f === '')) return
    if (/^-+$/.test(first)) {
      header ??= (lines[i - 1] ?? '').split(';').map(f => f.trim())
      return
    }
    if (/^\d+$/.test(first)) data.push({ no: i + 1, fields })
    else if (first.startsWith('*')) control.push({ no: i + 1, fields })
  })
  if (!header) {
    issues.add('error', file, null, null, 'no column header found')
    header = []
  }
  for (const d of data) {
    if (d.fields.length !== header.length) issues.add('warning', file, null, d.no, `expected ${header.length} fields, found ${d.fields.length}`)
  }
  return { header, data, control }
}

/** '*;;;Components for 000000000000200001:;15' -> ['200001', '15'] */
function controlNumber(fields: string[]): [string | null, string | null] {
  let key: string | null = null
  let number: string | null = null
  for (const f of fields.slice(1)) {
    const m = /(\d{6,})\s*:/.exec(f)
    if (m) key = stripZeros(m[1])
    else if (f && key !== null && number === null) number = parseSapNumber(f)
  }
  return [key, number]
}

export interface BomRow { product_id: string, product_desc: string, item_no: string, item_id: string, item_desc: string, qty: string, uom: string, source: string }

export function cleanBom(path: string, issues: IssueLog): BomRow[] {
  const file = basename(path)
  const { data, control } = readSapList(path, issues)
  const rows: BomRow[] = []
  for (const { no, fields: f } of data) {
    if (f.length < 8) continue
    const qty = parseSapNumber(f[5])
    if (!qty) {
      issues.add('error', file, null, no, 'unreadable quantity: line skipped')
      continue
    }
    rows.push({ product_id: stripZeros(f[0])!, product_desc: cleanText(f[1]) ?? '', item_no: cleanText(f[2]) ?? '', item_id: stripZeros(f[3])!,
      item_desc: cleanText(f[4]) ?? '', qty, uom: cleanText(f[6]) ?? '', source: `${file}, row ${no}` })
  }
  for (const { no, fields } of control) {
    const [product, expected] = controlNumber(fields)
    if (product && expected !== null) {
      const found = rows.filter(r => r.product_id === product).length
      if (found !== Number(expected)) issues.add('error', file, null, no, `product ${product}: SAP lists ${expected} components, we read ${found}`)
    }
  }
  return rows
}

export interface CostedRow { product_id: string, product_desc: string, item_no: string, item_id: string, qty: string, unit_cost: string, value: string, source: string }
export interface ProductTotal { product_id: string, material_cost: string, source: string }

export function cleanCostedBom(path: string, issues: IssueLog): { rows: CostedRow[], totals: ProductTotal[] } {
  const file = basename(path)
  const { data, control } = readSapList(path, issues)
  const rows: CostedRow[] = []
  for (const { no, fields: f } of data) {
    if (f.length < 10) continue
    const qty = parseSapNumber(f[5])
    const unit = parseSapNumber(f[7])
    const value = parseSapNumber(f[8])
    if (!qty || !unit || !value) {
      issues.add('error', file, null, no, 'missing qty, unit cost or value: line skipped')
      continue
    }
    if (new Decimal(qty).mul(unit).minus(value).abs().gt('0.0005')) {
      issues.add('warning', file, null, no, `qty x unit cost = ${new Decimal(qty).mul(unit).toFixed(4)}, value shows ${value}`)
    }
    rows.push({ product_id: stripZeros(f[0])!, product_desc: cleanText(f[1]) ?? '', item_no: cleanText(f[2]) ?? '', item_id: stripZeros(f[3])!,
      qty, unit_cost: unit, value, source: `${file}, row ${no}` })
  }
  const totals: ProductTotal[] = []
  for (const { no, fields } of control) {
    if (fields[0] === '**') {
      const expected = fields.slice(1).map(parseSapNumber).find(x => x !== null)
      if (expected && Number(expected) !== rows.length) issues.add('error', file, null, no, `SAP total says ${expected} lines, we read ${rows.length}`)
      continue
    }
    const [product, total] = controlNumber(fields)
    if (!product || total === null) continue
    const mine = rows.filter(r => r.product_id === product)
    const sum = mine.reduce((a, r) => a.plus(r.value), new Decimal(0))
    if (sum.minus(total).abs().gt(new Decimal('0.0005').mul(Math.max(1, mine.length)))) {
      issues.add('warning', file, null, no, `product ${product}: SAP total ${total} but lines add up to ${sum.toFixed(4)}`)
    }
    totals.push({ product_id: product, material_cost: total, source: `${file}, row ${no}` })
  }
  return { rows, totals }
}

export interface SapPrice { vendor_id: string, vendor_name: string, item_id: string, price: string, currency: string, per: number, valid_from: string, valid_to: string, source: string }

export function cleanPriceConditions(path: string, issues: IssueLog): SapPrice[] {
  const file = basename(path)
  const { data, control } = readSapList(path, issues)
  const rows: SapPrice[] = []
  for (const { no, fields: f } of data) {
    if (f.length < 11) continue
    const price = parseSapNumber(f[4])
    const from = parseSapDate(f[8])
    const to = parseSapDate(f[9])
    if (!price || !from || !to) {
      issues.add('error', file, null, no, 'unreadable price or dates: line skipped')
      continue
    }
    rows.push({ vendor_id: stripZeros(f[0])!, vendor_name: cleanText(f[1]) ?? '', item_id: stripZeros(f[2])!, price,
      currency: (cleanText(f[5]) ?? '').toUpperCase(), per: Number(parseSapNumber(f[6]) ?? 1) || 1, valid_from: from, valid_to: to,
      source: `${file}, row ${no}` })
  }
  for (const { no, fields } of control) {
    const [vendor, expected] = controlNumber(fields)
    if (vendor && expected !== null) {
      const found = rows.filter(r => r.vendor_id === vendor).length
      if (found !== Number(expected)) issues.add('error', file, null, no, `vendor ${vendor}: SAP lists ${expected} conditions, we read ${found}`)
    }
  }
  return rows
}

/** SE16 table dumps: 'Table:' line, 'Number of entries' line, then tab-separated rows. */
export function readSe16(path: string, issues: IssueLog): { no: number, r: Record<string, string> }[] {
  const file = basename(path)
  const lines = readLines(path)
  let expected: number | null = null
  let header: string[] | null = null
  const rows: { no: number, r: Record<string, string> }[] = []
  lines.forEach((line, i) => {
    if (line.startsWith('Number of entries')) expected = Number(line.replace(/\D/g, '') || 0)
    else if (line.startsWith('Table:') || !line.trim()) return
    else if (!header) header = line.split('\t').map(h => h.trim())
    else {
      const values = line.split('\t').map(v => v.trim())
      if (values.length !== header.length) {
        issues.add('warning', file, null, i + 1, `expected ${header.length} columns, found ${values.length}`)
        return
      }
      rows.push({ no: i + 1, r: Object.fromEntries(header.map((h, k) => [h, values[k]!])) })
    }
  })
  if (expected !== null && expected !== rows.length) issues.add('error', file, null, null, `header says ${expected} entries, we read ${rows.length}`)
  return rows
}

export function cleanMaterials(path: string, issues: IssueLog) {
  const file = basename(path)
  return readSe16(path, issues).map(({ no, r }) => ({ item_id: stripZeros(r.MATNR)!, type: r.MTART ?? '', group: r.MATKL ?? '',
    description: cleanText(r.MAKTX) ?? '', uom: r.MEINS ?? '', source: `${file}, row ${no}` }))
}

export function cleanVendors(path: string, issues: IssueLog) {
  const file = basename(path)
  return readSe16(path, issues).map(({ no, r }) => ({ vendor_id: stripZeros(r.LIFNR)!, name: cleanText(r.NAME1) ?? '', country: r.LAND1 ?? '',
    currency: r.WAERS ?? '', source: `${file}, row ${no}` }))
}

export function cleanFxRates(path: string, issues: IssueLog) {
  const file = basename(path)
  const out: { currency: string, valid_from: string, rate: string, source: string }[] = []
  for (const { no, r } of readSe16(path, issues)) {
    const from = parseInvertedDate(r.GDATU)
    const rate = parseSapNumber((r.UKURS ?? '').replace('.', ','))   // SE16 writes a dot here
    if (!from || !rate || r.TCURR !== 'MYR') {
      issues.add('error', file, null, no, 'unreadable rate, date or target currency')
      continue
    }
    const value = new Decimal(rate).mul(r.TFACT || 1).div(r.FFACT || 1)   // MYR per 1 unit of FCURR
    out.push({ currency: r.FCURR ?? '', valid_from: from, rate: value.toDecimalPlaces(6).toString(), source: `${file}, row ${no}` })
  }
  return out
}

/** The costing date printed in the costed BOM's header: 'Plant: 1000   Costing date: 01.12.2026'. */
export function sapCostingDate(path: string): string | null {
  for (const line of readLines(path).slice(0, 10)) {
    const m = /Costing date:\s*(\d{2}\.\d{2}\.\d{4})/i.exec(line)
    if (m) return parseSapDate(m[1])
  }
  return null
}
