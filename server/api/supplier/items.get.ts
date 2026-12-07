import { currencies, supplierItems } from '../../lib/submissions.ts'

export default defineEventHandler((event) => {
  const user = requireUser(event, ['supplier'])
  return { items: supplierItems(user.vendor_id!), currencies: currencies() }
})
