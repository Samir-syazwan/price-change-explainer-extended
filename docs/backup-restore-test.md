# Backup and restore test (PR-5)

Run on 2026-12-07 with `node scripts/backup-restore-test.ts` (Node v26.14.0), on a throw-away
database built from `sample_data/`. The same `npm run backup` and `npm run restore` commands are the ones in
[runbook.md](runbook.md).

```
1. Submission A (#1) created before the backup.
2. Backup OK: <temp>\backups\test.sqlite (292 KB, 35 ms) { users: 1, submissions: 1, audit: 3 }
3. Submission B (#2) created after the backup.
4. Database restored from the backup (server stopped; the old file is kept as app.sqlite.before-restore-<time>).
5. Checks:
   - PASS: submission A (#1) is back after the restore
   - PASS: submission B (#2), made after the backup, is not in the restored database
   - PASS: the audit trail has the creation of A (1 record)
   - PASS: SQLite integrity check
RESULT: PASS
```
