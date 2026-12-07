// Creates the first administrator, and (installed program only) saves the AI key and the two data folders in the
// user's settings file. Refused once any account exists.
import { z } from 'zod'
import { createSession, createUser, passwordProblem, userForSession } from '../../lib/auth.ts'
import { checkCompanyFolder, checkExportFolder } from '../../lib/importer.ts'
import { join } from 'node:path'
import { isInstalled, sampleDir, saveSettings, setting } from '../../lib/settings.ts'

const setupInput = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9._-]{3,32}$/, 'User name: 3 to 32 letters, digits, dots, dashes or underscores.'),
  display_name: z.string().trim().min(2, 'Enter your name.').max(80),
  password: z.string().min(12, 'Use at least 12 characters.').max(128),
  ai_key: z.string().trim().max(300).optional(),
  sap_export_dir: z.string().trim().max(500).optional(),
  company_files_dir: z.string().trim().max(500).optional(),
  model: z.string().trim().max(80).optional(),
  use_sample: z.boolean().optional(),
})

export default defineEventHandler(async (event) => {
  if (!setupAllowed(event)) throw createError({ statusCode: 403, statusMessage: 'Setup is finished or not allowed here.' })
  const input = await body(event, setupInput)
  const problem = passwordProblem(input.password, input.username)
  if (problem) throw createError({ statusCode: 400, statusMessage: problem, data: { fields: { password: problem } } })

  if (isInstalled()) {
    const fields: Record<string, string> = {}
    if (!input.ai_key && !setting('LLM_API_KEY')) fields.ai_key = 'Paste your AI service key and press Test key.'
    const sample = input.use_sample ? sampleDir() : null
    if (input.use_sample && !sample) fields.sap_export_dir = 'The sample data is missing from the install folder. Reinstall, or choose your own folders.'
    if (sample) {
      input.sap_export_dir = join(sample, 'exports')
      input.company_files_dir = join(sample, 'company_files')
    }
    else {
      if (!input.sap_export_dir && !setting('SAP_EXPORT_DIR')) fields.sap_export_dir = 'Choose the folder with the SAP export files, or press Use sample data.'
      if (!input.company_files_dir && !setting('COMPANY_FILES_DIR')) fields.company_files_dir = "Choose the folder with the company's Excel files, or press Use sample data."
    }
    if (input.sap_export_dir) {
      const c = checkExportFolder(input.sap_export_dir)
      if (!c.ok) fields.sap_export_dir = c.message
    }
    if (input.company_files_dir) {
      const c = checkCompanyFolder(input.company_files_dir)
      if (!c.ok) fields.company_files_dir = c.message
    }
    if (Object.keys(fields).length) throw createError({ statusCode: 400, statusMessage: 'Please check the highlighted fields.', data: { fields } })
    saveSettings({
      LLM_API_KEY: input.ai_key || undefined,
      LLM_MODEL: input.model || undefined,
      SAP_EXPORT_DIR: input.sap_export_dir || undefined,
      COMPANY_FILES_DIR: input.company_files_dir || undefined,
    })
  }

  if (!noAccounts()) throw createError({ statusCode: 409, statusMessage: 'An account already exists.' })
  const id = await createUser({ username: input.username, display_name: input.display_name, role: 'admin', password: input.password },
    { id: null, username: 'first-run-setup' }, event.context.requestId)
  const { token, expires } = createSession(id)
  setCookie(event, SESSION_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: isHttps(event), path: '/', expires })
  return { user: publicUser(userForSession(token)!) }
})
