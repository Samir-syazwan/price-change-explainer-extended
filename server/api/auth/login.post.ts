import { login } from '../../lib/auth.ts'
import { loginInput } from '../../../shared/schemas.ts'

export default defineEventHandler(async (event) => {
  const input = await body(event, loginInput)
  const r = await login(input.username, input.password, clientIp(event), event.context.requestId)
  if (!r.ok) throw createError({ statusCode: r.status, statusMessage: r.message })
  setCookie(event, SESSION_COOKIE, r.token, {
    httpOnly: true, sameSite: 'strict', secure: isHttps(event), path: '/', expires: r.expires,
  })
  return { user: publicUser(r.user) }
})
