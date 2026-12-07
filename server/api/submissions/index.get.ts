import { z } from 'zod'
import { listSubmissions } from '../../lib/submissions.ts'

const query = z.object({ status: z.enum(['pending', 'approved', 'rejected', 'withdrawn']).optional() })

export default defineEventHandler((event) => {
  const user = requireUser(event, ['supplier', 'item_manager', 'admin'])
  const q = check(query, getQuery(event))
  // A supplier only ever gets its own rows: the filter comes from its account, not from the request.
  return { submissions: listSubmissions({ vendorId: user.role === 'supplier' ? user.vendor_id! : undefined, status: q.status }) }
})
