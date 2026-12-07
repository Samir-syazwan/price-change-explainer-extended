import { decide } from '../../../lib/submissions.ts'
import { decisionInput } from '../../../../shared/schemas.ts'

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['item_manager'])
  const input = await body(event, decisionInput)
  return guarded(() => decide(idParam(event), input.decision, input.note, user, event.context.requestId))
})
