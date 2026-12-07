import { z } from 'zod'
import { audit } from '../../../lib/audit.ts'
import { compareProduct, defaultDate } from '../../../lib/compare.ts'
import { explain } from '../../../lib/explain.ts'
import { isoDate } from '../../../../shared/schemas.ts'

const input = z.object({ date: isoDate.optional() })

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['procurement', 'item_manager'])
  const b = await body(event, input)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^\d{1,18}$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Bad product number.' })
  const c = compareProduct(id, b.date ?? defaultDate())
  if (!c) throw createError({ statusCode: 404, statusMessage: 'Product not found.' })
  const answer = await explain(c, { userId: user.id, requestId: event.context.requestId })
  audit({ actor: user, action: 'explanation_requested', entity: 'product', entityId: id,
    newValue: { date: c.date, mode: answer.meta.mode, model: answer.meta.model }, requestId: event.context.requestId })
  return { comparison: c, answer }
})
