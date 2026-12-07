import { z } from 'zod'
import { all, get } from '../../lib/db.ts'

const query = z.object({
  q: z.string().trim().max(100).optional(),
  action: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
})

export default defineEventHandler((event) => {
  requireUser(event, ['admin'])
  const { q, action, page } = check(query, getQuery(event))
  const where: string[] = []
  const params: unknown[] = []
  if (action) {
    where.push('action = ?')
    params.push(action)
  }
  if (q) {
    // '!' escapes % and _ typed by the user, so they match literally
    where.push('(actor LIKE ? ESCAPE \'!\' OR entity_id LIKE ? ESCAPE \'!\' OR reason LIKE ? ESCAPE \'!\' OR new_value LIKE ? ESCAPE \'!\')')
    const like = `%${q.replace(/[%_!]/g, m => `!${m}`)}%`
    params.push(like, like, like, like)
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const size = 50
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_log ${w}`, ...params)!.n
  const rows = all(`SELECT id, at, actor, action, entity, entity_id, old_value, new_value, reason, request_id FROM audit_log ${w}
                    ORDER BY id DESC LIMIT ? OFFSET ?`, ...params, size, (page - 1) * size)
  const actions = all<{ action: string }>('SELECT DISTINCT action FROM audit_log ORDER BY action').map(r => r.action)
  return { total, page, size, rows, actions }
})
