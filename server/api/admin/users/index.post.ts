import { createUser, passwordProblem } from '../../../lib/auth.ts'
import { get } from '../../../lib/db.ts'
import { userInput } from '../../../../shared/schemas.ts'

export default defineEventHandler(async (event) => {
  const admin = requireUser(event, ['admin'])
  const input = await body(event, userInput)
  const problem = passwordProblem(input.password, input.username)
  if (problem) throw createError({ statusCode: 400, statusMessage: problem, data: { fields: { password: problem } } })
  if (get('SELECT 1 FROM users WHERE username = ?', input.username)) {
    throw createError({ statusCode: 409, statusMessage: 'This user name is taken.', data: { fields: { username: 'This user name is taken.' } } })
  }
  if (input.role === 'supplier' && !get('SELECT 1 FROM vendors WHERE vendor_id = ?', input.vendor_id)) {
    throw createError({ statusCode: 400, statusMessage: 'Unknown SAP supplier.', data: { fields: { vendor_id: 'Choose a supplier from the list.' } } })
  }
  const id = await createUser({ ...input, email: input.email || null, vendor_id: input.vendor_id || null }, admin, event.context.requestId)
  setResponseStatus(event, 201)
  return { id }
})
