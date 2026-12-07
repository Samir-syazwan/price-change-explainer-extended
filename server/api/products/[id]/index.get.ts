import { z } from 'zod'
import { compareProduct, defaultDate } from '../../../lib/compare.ts'
import { isoDate } from '../../../../shared/schemas.ts'

const query = z.object({ date: isoDate.optional() })

export default defineEventHandler((event) => {
  requireUser(event, ['procurement', 'item_manager'])
  const q = check(query, getQuery(event))
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^\d{1,18}$/.test(id)) throw createError({ statusCode: 400, statusMessage: 'Bad product number.' })
  const c = compareProduct(id, q.date ?? defaultDate())
  if (!c) throw createError({ statusCode: 404, statusMessage: 'Product not found.' })
  return c
})
