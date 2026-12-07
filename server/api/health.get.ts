// Health check for operators, Docker and the installer (PR-2). Public, so it says nothing secret:
// whether the database answers, and when the last import ran and how it went.
import { get } from '../lib/db.ts'

export default defineEventHandler((event) => {
  try {
    const started = performance.now()
    get('SELECT 1')
    const migration = get<{ id: number }>('SELECT MAX(id) AS id FROM schema_migrations')
    const lastImport = get<{ finished_at: string | null, ok: number }>('SELECT finished_at, ok FROM import_runs ORDER BY id DESC LIMIT 1')
    return {
      status: 'ok',
      version: '1.0.0',
      database: { ok: true, ms: Math.round(performance.now() - started), schema: migration?.id ?? 0 },
      last_import: lastImport ? { finished_at: lastImport.finished_at, ok: !!lastImport.ok } : null,
    }
  }
  catch {
    setResponseStatus(event, 503)
    return { status: 'error', database: { ok: false } }
  }
})
