import { describe, expect, it } from 'vitest'
import { parsePrice, parseSapDate, parseSapNumber, safeCsvCell } from '../../server/lib/parsing.ts'
import { classifyReason } from '../../server/lib/excel.ts'
import { submissionInput, userInput } from '../../shared/schemas.ts'

describe('parsing the legacy formats', () => {
  it('reads SAP numbers and dates', () => {
    expect(parseSapNumber('1.234,56')).toBe('1234.56')
    expect(parseSapNumber('0,76')).toBe('0.76')
    expect(parseSapDate('01.12.2026')).toBe('2026-12-01')
  })
  it('reads messy prices from the price lists', () => {
    expect(parsePrice('USD 2.640')).toEqual(['2.64', 'USD'])
    expect(parsePrice('1,234.50')[0]).toBe('1234.5')
    expect(parsePrice('n/a')[0]).toBeNull()
  })
  it('blocks spreadsheet formulas in exported CSV cells', () => {
    expect(safeCsvCell('=HYPERLINK("x")')).toMatch(/^"'=/)
    expect(safeCsvCell('+1')).toBe('\'+1')
    expect(safeCsvCell('-12.5')).toBe('-12.5')
    expect(safeCsvCell('a,b')).toBe('"a,b"')
  })
  it('recognises blank and vague reasons without AI', () => {
    expect(classifyReason('')).toBe('blank')
    expect(classifyReason('price adjustment.')).toBe('vague')
    expect(classifyReason('labour cost ?')).toBe('unsure')
    expect(classifyReason('Steel coil up 6% (mill notice)')).toBe('stated')
  })
})

describe('input rules shared by page and server', () => {
  const ok = { item_id: '100010', price: '12.3456', currency: 'MYR', per: 1, effective_date: '2027-01-01', reason: 'Resin price up 5% (maker notice)' }
  it('accepts a good submission', () => expect(submissionInput.safeParse(ok).success).toBe(true))
  it('refuses bad prices, dates and short reasons', () => {
    for (const bad of [{ price: '-1' }, { price: '1,000' }, { price: '0' }, { effective_date: '2027-02-30' }, { reason: 'up' }, { per: 10 }, { currency: 'ringgit' }]) {
      expect(submissionInput.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad)).toBe(false)
    }
  })
  it('a supplier account needs its SAP supplier', () => {
    expect(userInput.safeParse({ username: 'abc', display_name: 'Abc', role: 'supplier', password: 'x'.repeat(12) }).success).toBe(false)
  })
})
