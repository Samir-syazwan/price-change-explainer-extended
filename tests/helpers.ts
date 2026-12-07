// Test set-up: a fresh database file per test file, filled from the fictional sample data (never company data).
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const SAMPLE_EXPORTS = resolve('sample_data/exports')
export const SAMPLE_COMPANY = resolve('sample_data/company_files')

export function freshDbPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'pce-test-')), 'test.sqlite')
}

export async function importedDb() {
  process.env.DATABASE_PATH = freshDbPath()
  process.env.LOG_DIR = join(tmpdir(), 'pce-test-logs')
  const { closeDb } = await import('../server/lib/db.ts')
  closeDb()
  const { runImport } = await import('../server/lib/importer.ts')
  const r = await runImport(SAMPLE_EXPORTS, SAMPLE_COMPANY, { id: null, username: 'test' })
  if (!r.ok) throw new Error('sample import failed')
  return r
}

/** Test passwords: fake, only for the test database. */
export const TEST_PASSWORD = 'Fake-Test-Password-123'
