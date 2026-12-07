// First-run pop-up, "Test key" button: one tiny request to the AI service (it looks the model up; no tokens are
// used), so a wrong key is caught before it is saved. Same limits as the setup page itself: only while no account
// exists, only from this computer. The key is not stored or logged here.
import { z } from 'zod'
import { setting } from '../../lib/settings.ts'

const input = z.object({
  ai_key: z.string().trim().min(10, 'Paste your key first.').max(300),
  model: z.string().trim().max(80).optional(),
})

export default defineEventHandler(async (event) => {
  if (!setupAllowed(event)) throw createError({ statusCode: 403, statusMessage: 'Setup is finished or not allowed here.' })
  const { ai_key, model } = await body(event, input)
  const name = model || setting('LLM_MODEL', 'gpt-6-luna')!
  const { default: OpenAI } = await import('openai')
  const client = new OpenAI({ apiKey: ai_key, timeout: 15_000, maxRetries: 0 })
  try {
    await client.models.retrieve(name)
    return { ok: true, message: `Key accepted. Model ${name} is available.` }
  }
  catch (e) {
    const status = (e as { status?: number }).status
    if (status === 401) return { ok: false, message: 'The AI service rejected this key. Check that you copied all of it.' }
    if (status === 404) return { ok: false, message: `The key works, but model ${name} is not available to it. Change the model under Advanced.` }
    if (status === 429) return { ok: false, message: 'The key is valid but has no credit or is over its limit. Check your account at platform.openai.com.' }
    return { ok: false, message: 'Could not reach the AI service. Check the internet connection and try again.' }
  }
})
