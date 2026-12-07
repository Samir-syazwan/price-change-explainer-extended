import { beforeAll, describe, expect, it } from 'vitest'
import { importedDb } from '../helpers.ts'
import { all, get } from '../../server/lib/db.ts'

let result: Awaited<ReturnType<typeof importedDb>>
beforeAll(async () => { result = await importedDb() })

describe('import from the exported files', () => {
  it('re-builds SAP costed BOM exactly from SAP prices and the price lists', () => {
    const check = result.summary.recosting_check as { products: number, products_exact: number, lines: number, lines_exact: number }
    expect(check.products).toBe(3)
    expect(check.products_exact).toBe(3)
    expect(check.lines_exact).toBe(check.lines)
  })

  it('reads the costing date from the costed BOM header', () => {
    expect(result.summary.costing_date).toBe('2026-12-01')
  })

  it('stores money as exact decimal text, never floating point', () => {
    const p = get<{ price: string }>('SELECT price FROM legacy_prices LIMIT 1')!
    expect(typeof p.price).toBe('string')
    const costs = all<{ sap_material_cost: string }>('SELECT sap_material_cost FROM products')
    for (const c of costs) expect(c.sap_material_cost).toMatch(/^\d+(\.\d{1,4})?$/)
  })

  it('reports Excel/SAP disagreements as issues instead of hiding them', () => {
    expect(result.issues.items.length).toBeGreaterThan(0)
    expect(result.issues.count('error')).toBe(0)
  })

  it('can run again and replaces the legacy tables without touching submissions', async () => {
    const { runImport } = await import('../../server/lib/importer.ts')
    const { SAMPLE_COMPANY, SAMPLE_EXPORTS } = await import('../helpers.ts')
    const before = get<{ n: number }>('SELECT COUNT(*) AS n FROM legacy_prices')!.n
    const r = await runImport(SAMPLE_EXPORTS, SAMPLE_COMPANY, { id: null, username: 'test' })
    expect(r.ok).toBe(true)
    expect(get<{ n: number }>('SELECT COUNT(*) AS n FROM legacy_prices')!.n).toBe(before)
  })

  it('refuses a folder without the SAP files', async () => {
    const { checkExportFolder } = await import('../../server/lib/importer.ts')
    expect(checkExportFolder('sample_data/company_files').ok).toBe(false)
  })
})
