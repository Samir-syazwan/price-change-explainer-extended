// Prepares a fresh database from the fictional sample data, with test accounts (fake passwords, test only),
// then starts the built server on it.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'pce-e2e-')), 'e2e.sqlite')
process.env.LOG_DIR = join(tmpdir(), 'pce-e2e-logs')
process.env.LLM_API_KEY = ''
process.env.OPENAI_API_KEY = ''
process.env.MAX_DAYS_AHEAD = '100000'

const { runImport } = await import('../../server/lib/importer.ts')
const { createUser } = await import('../../server/lib/auth.ts')
const { get, closeDb } = await import('../../server/lib/db.ts')
await runImport(resolve('sample_data/exports'), resolve('sample_data/company_files'), { id: null, username: 'e2e' })
const vendor = get<{ vendor_id: string }>(`SELECT vendor_id FROM legacy_prices WHERE currency = 'MYR' GROUP BY vendor_id ORDER BY COUNT(*) DESC LIMIT 1`)!.vendor_id
const sys = { id: null, username: 'e2e' }
const password = 'Fake-E2E-Password-123'
await createUser({ username: 'e2e.supplier', display_name: 'E2E Supplier', role: 'supplier', vendor_id: vendor, password }, sys)
await createUser({ username: 'e2e.manager', display_name: 'E2E Manager', role: 'item_manager', password }, sys)
await createUser({ username: 'e2e.procurement', display_name: 'E2E Procurement', role: 'procurement', password }, sys)
closeDb()
await import(pathToFileURL(resolve('.output/server/index.mjs')).href)
