import { withdraw } from '../../../lib/submissions.ts'

export default defineEventHandler((event) => {
  const user = requireUser(event, ['supplier'])
  return guarded(() => withdraw(idParam(event), user, event.context.requestId))
})
