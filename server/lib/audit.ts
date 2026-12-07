// The audit trail (PR-4): who did what, when, old and new value, reason. Append only: the database's triggers
// refuse any UPDATE or DELETE on audit_log, so not even this application can change a record.
import type { DatabaseSync } from 'node:sqlite'
import { db, now } from './db.ts'

export interface Actor { id: number | null, username: string }

export const SYSTEM: Actor = { id: null, username: 'system' }

export function audit(entry: {
  actor: Actor
  action: string
  entity?: string
  entityId?: string | number
  oldValue?: unknown
  newValue?: unknown
  reason?: string | null
  requestId?: string | null
}, conn: DatabaseSync = db()): void {
  conn.prepare(`INSERT INTO audit_log (at, actor_id, actor, action, entity, entity_id, old_value, new_value, reason, request_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    now(), entry.actor.id, entry.actor.username, entry.action, entry.entity ?? null,
    entry.entityId === undefined ? null : String(entry.entityId),
    entry.oldValue === undefined ? null : JSON.stringify(entry.oldValue),
    entry.newValue === undefined ? null : JSON.stringify(entry.newValue),
    entry.reason ?? null, entry.requestId ?? null,
  )
}
