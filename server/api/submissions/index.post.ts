import { createSubmission } from '../../lib/submissions.ts'
import { submissionInput } from '../../../shared/schemas.ts'

export default defineEventHandler(async (event) => {
  const user = requireUser(event, ['supplier'])
  const input = await body(event, submissionInput)
  setResponseStatus(event, 201)
  return guarded(() => createSubmission(input, user, event.context.requestId))
})
