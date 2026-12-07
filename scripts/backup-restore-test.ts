// Backup and restore test (PR-5), on a throw-away database made from the fictional sample:
//   node scripts/backup-restore-test.ts
// 1. a supplier submits price A;  2. npm run backup;  3. the supplier submits price B (after the backup);
// 4. npm run restore;  5. check: A is back, B is gone (it was made after the backup), the audit trail is intact.
// Writes the result to docs/backup-restore-test.md and exits 1 if any check fails.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const dir = mkdtempSync(join(tmpdir(), 'pce-backup-test-'))
Object.assign(process.env, {
  DATABASE_PATH: join(dir, 'app.sqlite'), BACKUP_DIR: join(dir, 'backups'), LOG_DIR: join(dir, 'logs'),
  LLM_API_KEY: '', OPENAI_API_KEY: '', MAX_DAYS_AHEAD: '100000',
})
const lines: string[] = []
const say = (s: string) => {
  console.log(s)
  lines.push(s)
}
function step(cmd: string[]): string {
  const r = spawnSync(process.execPath, cmd, { env: process.env, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${cmd.join(' ')} failed: ${r.stderr}`)
  return r.stdout.trim().split('\n').filter(l => /Backup OK|Restored|restored/i.test(l)).join(' ') || r.stdout.trim().split('\n').pop()!
}

const { runImport } = await import('../server/lib/importer.ts')
const { createUser, createSession, userForSession } = await import('../server/lib/auth.ts')
const { get, closeDb } = await import('../server/lib/db.ts')
const { createSubmission, supplierItems } = await import('../server/lib/submissions.ts')

await runImport(resolve('sample_data/exports'), resolve('sample_data/company_files'), { id: null, username: 'backup-test' })
const vendor = get<{ vendor_id: string }>('SELECT vendor_id FROM legacy_prices GROUP BY vendor_id ORDER BY COUNT(*) DESC LIMIT 1')!.vendor_id
const uid = await createUser({ username: 'bt.supplier', display_name: 'Backup Test Supplier', role: 'supplier', vendor_id: vendor, password: 'Fake-Backup-Test-123' }, { id: null, username: 'backup-test' })
const supplier = userForSession(createSession(uid).token)!
const item = supplierItems(vendor).find(i => i.current)!
const sub = (date: string, reason: string) => createSubmission({ item_id: item.item_id, price: item.current!.price, currency: item.current!.currency,
  per: item.current!.per as 1 | 100 | 1000, effective_date: date, reason }, supplier).id

const a = sub('2099-01-01', 'Backup test A: made before the backup')
closeDb()
say(`1. Submission A (#${a}) created before the backup.`)
say(`2. ${step(['scripts/backup.ts', join(dir, 'backups', 'test.sqlite')]).replace(dir, '<temp>').replace('[Object: null prototype] ', '')}`)
const b = sub('2099-02-01', 'Backup test B: made after the backup')
closeDb()
say(`3. Submission B (#${b}) created after the backup.`)
step(['scripts/restore.ts', join(dir, 'backups', 'test.sqlite'), '--yes'])
say('4. Database restored from the backup (server stopped; the old file is kept as app.sqlite.before-restore-<time>).')

const check = new DatabaseSync(process.env.DATABASE_PATH!, { readOnly: true })
const has = (id: number) => !!check.prepare('SELECT 1 FROM submissions WHERE id = ?').get(id)
const audit = check.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'submission_created'`).get() as { n: number }
const integrity = (check.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check
const results = [
  [`submission A (#${a}) is back after the restore`, has(a)],
  [`submission B (#${b}), made after the backup, is not in the restored database`, !has(b)],
  ['the audit trail has the creation of A (1 record)', audit.n === 1],
  ['SQLite integrity check', integrity === 'ok'],
] as const
check.close()
say('5. Checks:')
for (const [what, ok] of results) say(`   - ${ok ? 'PASS' : 'FAIL'}: ${what}`)
const pass = results.every(([, ok]) => ok)
say(pass ? 'RESULT: PASS' : 'RESULT: FAIL')

writeFileSync('docs/backup-restore-test.md', `# Backup and restore test (PR-5)

Run on ${new Date().toISOString().slice(0, 10)} with \`node scripts/backup-restore-test.ts\` (Node ${process.version}), on a throw-away
database built from \`sample_data/\`. The same \`npm run backup\` and \`npm run restore\` commands are the ones in
[runbook.md](runbook.md).

\`\`\`
${lines.join('\n')}
\`\`\`
`)
process.exit(pass ? 0 : 1)
