import { isInstalled, masked, sampleDir, setting } from '../../lib/settings.ts'

export default defineEventHandler((event) => {
  const needed = setupAllowed(event)
  return {
    needed,
    installed: isInstalled(),
    // Shown on the setup page only: the key is masked, the folders are shown so the user can check them.
    ai_key: needed ? masked(setting('LLM_API_KEY')) : undefined,
    sap_export_dir: needed ? setting('SAP_EXPORT_DIR') ?? '' : undefined,
    company_files_dir: needed ? setting('COMPANY_FILES_DIR') ?? '' : undefined,
    model: needed ? setting('LLM_MODEL', 'gpt-6-luna') : undefined,
    sample_available: needed ? !!sampleDir() : undefined,
  }
})
