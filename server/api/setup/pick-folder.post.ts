// First-run pop-up, "Browse…" button (installed program on Windows only): opens the Windows folder picker on this
// computer and says in plain words what it found in the chosen folder. Same limits as the setup page: only while no
// account exists and only from this computer. It reads the folder; it never changes it.
import { execFile } from 'node:child_process'
import { z } from 'zod'
import { checkCompanyFolder, checkExportFolder } from '../../lib/importer.ts'
import { isInstalled } from '../../lib/settings.ts'

const input = z.object({ kind: z.enum(['exports', 'company']), path: z.string().trim().max(500).optional() })

function pick(title: string): Promise<string> {
  const script = 'Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; '
    + `$d.Description = '${title}'; $d.ShowNewFolderButton = $false; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }`
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { windowsHide: true, timeout: 600_000 },
      (_err, stdout) => resolve(String(stdout ?? '').trim()))
  })
}

export default defineEventHandler(async (event) => {
  if (!setupAllowed(event) || !isInstalled()) throw createError({ statusCode: 403, statusMessage: 'Setup is finished or not allowed here.' })
  const { kind, path } = await body(event, input)
  // With a path: only check it (the user typed it). Without: open the picker.
  const dir = path || (process.platform === 'win32'
    ? await pick(kind === 'exports' ? 'Folder with the SAP export files' : 'Folder with the price lists and old product BOM sheets')
    : '')
  if (!dir) return { path: '', ok: false, message: '' }
  const c = kind === 'exports' ? checkExportFolder(dir) : checkCompanyFolder(dir)
  return { path: dir, ok: c.ok, message: c.message }
})
