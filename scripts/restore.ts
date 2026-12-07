// Restore the database from a backup made by `npm run backup` (PR-15). Stop the server first.
//   npm run restore -- <backup file> --yes
// The current database is kept next to it as app.sqlite.before-restore-<date-time>, so a restore can be undone.
import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { databasePath } from '../server/lib/settings.ts'

const file = process.argv[2]
if (!file || !process.argv.includes('--yes')) {
  console.error('Usage: npm run restore -- <backup file> --yes   (stop the server first)')
  process.exit(2)
}
if (!existsSync(file)) {
  console.error(`${file} not found.`)
  process.exit(2)
}
function isGoodBackup(path: string): boolean {
  try {
    const check = new DatabaseSync(path, { readOnly: true })
    const ok = (check.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check
    const tables = check.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('users', 'submissions', 'audit_log')`).get() as { n: number }
    check.close()
    return ok === 'ok' && tables.n === 3
  }
  catch {
    return false
  }
}
if (!isGoodBackup(file)) {
  console.error('This file is not a good backup of this system. Nothing was changed.')
  process.exit(1)
}
const target = databasePath()
if (existsSync(target)) {
  const keep = `${target}.before-restore-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}`
  renameSync(target, keep)
  console.log(`Current database kept as ${keep}`)
}
for (const ext of ['-wal', '-shm']) rmSync(`${target}${ext}`, { force: true })
copyFileSync(file, target)
console.log(`Restored ${file} -> ${target}. Start the server again.`)
