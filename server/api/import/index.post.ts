// Run the import job from the page. The folders come from the settings, never from the request, so a user cannot
// make the server read any other folder.
import { runImport } from '../../lib/importer.ts'
import { setting } from '../../lib/settings.ts'

let running = false

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['admin', 'item_manager'])
  const exportsDir = setting('SAP_EXPORT_DIR')
  const companyDir = setting('COMPANY_FILES_DIR')
  if (!exportsDir || !companyDir) throw createError({ statusCode: 400, statusMessage: 'The data folders are not set (SAP_EXPORT_DIR and COMPANY_FILES_DIR). Ask the operator.' })
  if (running) throw createError({ statusCode: 409, statusMessage: 'An import is already running.' })
  running = true
  try {
    const r = await runImport(exportsDir, companyDir, user)
    return { run: r.runId, ok: r.ok, summary: r.summary, counts: { error: r.issues.count('error'), warning: r.issues.count('warning'), info: r.issues.count('info') } }
  }
  finally {
    running = false
  }
})
