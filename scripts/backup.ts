// Back up the database while the system runs (PR-15). SQLite's VACUUM INTO writes a consistent copy even while
// people are using the system; the copy is then opened and checked.
//   npm run backup                      -> backups/app-<date-time>.sqlite (or BACKUP_DIR)
//   npm run backup -- <file>
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { db } from '../server/lib/db.ts'
import { isInstalled, numberSetting, setting, userDataDir } from '../server/lib/settings.ts'

const dir = setting('BACKUP_DIR') ? resolve(setting('BACKUP_DIR')!) : isInstalled() ? join(userDataDir(), 'backups') : resolve('backups')
const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')
const target = resolve(process.argv[2] ?? join(dir, `app-${stamp}.sqlite`))
if (existsSync(target)) {
  console.error(`${target} already exists.`)
  process.exit(2)
}
mkdirSync(dirname(target), { recursive: true })
const started = Date.now()
db().prepare('VACUUM INTO ?').run(target)

const copy = new DatabaseSync(target, { readOnly: true })
const ok = (copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check
const counts = copy.prepare('SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM submissions) AS submissions, (SELECT COUNT(*) FROM audit_log) AS audit FROM sqlite_master LIMIT 1').get()
copy.close()
if (ok !== 'ok') {
  console.error(`Backup written but the check failed: ${ok}`)
  process.exit(1)
}
console.log(`Backup OK: ${target} (${Math.round(statSync(target).size / 1024)} KB, ${Date.now() - started} ms)`, counts)

// Keep the newest KEEP_BACKUPS files made by this script (default 30) in the default folder.
if (!process.argv[2]) {
  const keep = numberSetting('KEEP_BACKUPS', 30)
  const files = readdirSync(dir).filter(f => /^app-\d{14}\.sqlite$/.test(f)).sort().reverse()
  for (const f of files.slice(keep)) {
    unlinkSync(join(dir, f))
    console.log(`Removed old backup ${f}`)
  }
}
