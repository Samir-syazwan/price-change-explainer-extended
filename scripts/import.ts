// Run the import job from the command line (operators, cron, developers).
//   npm run import                      folders from SAP_EXPORT_DIR and COMPANY_FILES_DIR
//   npm run import -- <exports> <company_files>
import { runImport } from '../server/lib/importer.ts'
import { setting } from '../server/lib/settings.ts'

const [exportsArg, companyArg] = process.argv.slice(2)
const exportsDir = exportsArg ?? setting('SAP_EXPORT_DIR')
const companyDir = companyArg ?? setting('COMPANY_FILES_DIR')
if (!exportsDir || !companyDir) {
  console.error('Set SAP_EXPORT_DIR and COMPANY_FILES_DIR, or pass the two folders.')
  process.exit(2)
}
const result = await runImport(exportsDir, companyDir, { id: null, username: 'import-script' })
console.log(JSON.stringify({ run: result.runId, ok: result.ok, ...result.summary }, null, 2))
console.log(`issues: ${result.issues.count('error')} errors, ${result.issues.count('warning')} warnings, ${result.issues.count('info')} info`)
for (const i of result.issues.items.filter(x => x.severity === 'error')) console.log(`  ERROR ${i.file}${i.row ? ` row ${i.row}` : ''}: ${i.message}`)
process.exit(result.ok ? 0 : 1)
