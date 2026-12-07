// Small helpers that turn messy text from the legacy files into clean values.
// Numbers come back as exact decimal TEXT ('0.7637'), never floats. Missing or unreadable values come back as
// null, so the caller reports them as an issue with file, sheet and row; nothing is guessed silently.
import { statSync } from 'node:fs'
import { basename, extname } from 'node:path'
import Decimal from 'decimal.js'

export const MAX_FILE_BYTES = 10 * 1024 * 1024
const ALLOWED = new Set(['.csv', '.txt', '.xlsx'])

export class FileRejected extends Error {}

/** Only read the file types we expect, up to a size limit. */
export function checkFile(path: string): void {
  const ext = extname(path).toLowerCase()
  if (!ALLOWED.has(ext)) throw new FileRejected(`${basename(path)}: file type ${ext} is not allowed`)
  const size = statSync(path).size
  if (size > MAX_FILE_BYTES) throw new FileRejected(`${basename(path)}: ${size} bytes is over the limit`)
}

export function cleanText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value).replace(/\s+/g, ' ').trim()
  return text || null
}

/** SAP pads codes with zeros: '000000000000100009' -> '100009'. */
export function stripZeros(code: unknown): string | null {
  const t = cleanText(code)
  if (t === null) return null
  return t.replace(/^0+/, '') || '0'
}

function decimalText(text: string): string | null {
  try {
    const d = new Decimal(text)
    return d.isFinite() ? d.toString() : null
  }
  catch {
    return null
  }
}

/** SAP list numbers are European: '13,02820' -> '13.0282', '1,000' -> '1' (one, not a thousand),
 *  '1.234,50' -> '1234.5', '3,45-' -> '-3.45' (minus sign at the end). */
export function parseSapNumber(value: unknown): string | null {
  const t = cleanText(value)
  if (t === null) return null
  const negative = t.endsWith('-') || t.startsWith('-')
  const body = t.replace(/^-+|-+$/g, '').replace(/\./g, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(body)) return null
  const d = decimalText(body)
  return d === null ? null : negative ? new Decimal(d).neg().toString() : d
}

function isoDate(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

/** SAP dates: '01.12.2026' (day.month.year). */
export function parseSapDate(value: unknown): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(cleanText(value) ?? '')
  return m ? isoDate(+m[3]!, +m[2]!, +m[1]!) : null
}

/** SAP exchange-rate dates are 'inverted': 99999999 minus YYYYMMDD ('79738998' -> 2026-10-01). */
export function parseInvertedDate(value: unknown): string | null {
  const t = cleanText(value)
  if (!t || !/^\d{8}$/.test(t)) return null
  const real = String(99999999 - Number(t))
  return isoDate(+real.slice(0, 4), +real.slice(4, 6), +real.slice(6, 8))
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

function fullYear(y: string): number {
  const n = Number(y)
  return y.length === 2 ? 2000 + n : n
}

/** Excel cells hold a real date or text like '01-Jan-26', '01/09/2024' (Malaysia writes the day first). */
export function parseExcelDate(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? null : isoDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate())
  }
  const t = cleanText(value)
  if (!t) return null
  let m = /^(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})$/.exec(t)
  if (m && MONTHS[m[2]!.toLowerCase()]) return isoDate(fullYear(m[3]!), MONTHS[m[2]!.toLowerCase()]!, +m[1]!)
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})$/.exec(t)
  if (m) return isoDate(fullYear(m[3]!), +m[2]!, +m[1]!)
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t)
  if (m) return isoDate(+m[1]!, +m[2]!, +m[3]!)
  return null
}

/** A price cell: a number, empty, or text like 'CNY 21.58'. Returns [price, currency written in the cell]. */
export function parsePrice(value: unknown): [string | null, string | null] {
  if (value === null || value === undefined) return [null, null]
  if (typeof value === 'number') return [Number.isFinite(value) ? decimalText(String(value)) : null, null]
  const t = cleanText(value)
  if (!t) return [null, null]
  const m = /^([A-Z]{3})\s*(\d+(?:[.,]\d+)?)$/.exec(t.toUpperCase())
  if (m) return [decimalText(m[2]!.replace(',', '.')), m[1]!]
  const plain = t.replace(/,/g, '')
  return [/^-?\d+(\.\d+)?$/.test(plain) ? decimalText(plain) : null, null]
}

/** 'Price per' quantity: 1, 100 or 1000. 'pc' (piece) means 1. */
export function parsePer(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return value > 0 ? Math.trunc(value) : null
  const t = cleanText(value)
  if (!t) return null
  if (['pc', 'pcs', 'ea', 'each', 'unit'].includes(t.toLowerCase())) return 1
  const digits = t.replace(/\D/g, '')
  return digits ? Number(digits) : null
}

/** Stop spreadsheet formula injection in the CSV files we export (cells starting = + - @ tab CR). */
export function safeCsvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value)
  if (/^[=+@\t\r]/.test(s) || /^-[^\d. ]/.test(s)) s = `'${s}`
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
