import { z } from 'zod'
import { defaultDate, listProducts } from '../../lib/compare.ts'
import { isoDate } from '../../../shared/schemas.ts'

const query = z.object({ date: isoDate.optional() })

export default defineEventHandler((event) => {
  requireUser(event, ['procurement', 'item_manager'])
  const q = check(query, getQuery(event))
  const date = q.date ?? defaultDate()
  return { date, default_date: defaultDate(), products: listProducts(date) }
})
