import { all, get } from '../../lib/db.ts'
import { setting } from '../../lib/settings.ts'

export default defineEventHandler((event) => {
  requireUser(event, ['admin', 'item_manager'])
  const last = get<{ id: number, started_at: string, finished_at: string | null, started_by: string, ok: number, summary: string | null }>(
    'SELECT id, started_at, finished_at, started_by, ok, summary FROM import_runs ORDER BY id DESC LIMIT 1')
  const issues = last ? all('SELECT severity, file, sheet, row, message FROM import_issues WHERE run_id = ? ORDER BY CASE severity WHEN \'error\' THEN 0 WHEN \'warning\' THEN 1 ELSE 2 END, file, row', last.id) : []
  return {
    folders: { sap_export_dir: setting('SAP_EXPORT_DIR') ?? null, company_files_dir: setting('COMPANY_FILES_DIR') ?? null },
    last: last ? { ...last, ok: !!last.ok, summary: last.summary ? JSON.parse(last.summary) : null } : null,
    issues,
  }
})
