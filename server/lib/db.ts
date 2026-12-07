// The system's own database: one SQLite file (Node's built-in node:sqlite, no native driver to install).
// Never the legacy database: the legacy system is only read through its exported files (importer.ts).
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MIGRATIONS } from '../db/migrations.ts'
import { databasePath } from './settings.ts'

let current: DatabaseSync | null = null
let currentPath = ''

export type Row = Record<string, unknown>

/** Open (once) and migrate the database. */
export function db(): DatabaseSync {
  const path = databasePath()
  if (current && currentPath === path) return current
  if (current) current.close()
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const conn = new DatabaseSync(path)
  conn.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  migrate(conn)
  current = conn
  currentPath = path
  return conn
}

export function closeDb(): void {
  current?.close()
  current = null
  currentPath = ''
}

export function migrate(conn: DatabaseSync): number[] {
  conn.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  const done = new Set((conn.prepare('SELECT id FROM schema_migrations').all() as Row[]).map(r => Number(r.id)))
  const applied: number[] = []
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue
    tx(conn, () => {
      conn.exec(m.sql)
      conn.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, now())
    })
    applied.push(m.id)
  }
  return applied
}

/** Run fn in one transaction: all or nothing. */
export function tx<T>(conn: DatabaseSync, fn: () => T): T {
  conn.exec('BEGIN IMMEDIATE')
  try {
    const out = fn()
    conn.exec('COMMIT')
    return out
  }
  catch (e) {
    conn.exec('ROLLBACK')
    throw e
  }
}

export function all<T = Row>(sql: string, ...params: unknown[]): T[] {
  return db().prepare(sql).all(...(params as never[])) as T[]
}

export function get<T = Row>(sql: string, ...params: unknown[]): T | undefined {
  return db().prepare(sql).get(...(params as never[])) as T | undefined
}

export function run(sql: string, ...params: unknown[]) {
  return db().prepare(sql).run(...(params as never[]))
}

export function now(): string {
  return new Date().toISOString()
}

/** Today's date in Malaysia (effective dates are Malaysian calendar dates). */
export function todayMY(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date())
}
