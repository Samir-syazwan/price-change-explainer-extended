// Launcher of the installed program (the Start menu and desktop shortcuts run: node\node.exe launcher.mjs).
// It starts the built Nuxt server on 127.0.0.1 (port 3210, or a free one if that is busy), waits until /api/health
// answers and opens the browser: on the first run at the setup pop-up, afterwards at the sign-in page.
// Closing this window stops the program. Settings, database and logs live in %APPDATA%\PriceChangeExplainerExtended.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const appDir = dirname(fileURLToPath(import.meta.url))
const PREFERRED_PORT = 3210

function freePort(port) {
  return new Promise((resolve) => {
    const s = createServer()
    s.once('error', () => resolve(port === 0 ? null : freePort(0)))
    s.listen(port, '127.0.0.1', () => {
      const { port: p } = s.address()
      s.close(() => resolve(p))
    })
  })
}

async function waitForHealth(url, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    try {
      const r = await fetch(`${url}api/health`)
      if (r.ok) return true
    }
    catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 500))
  }
  return false
}

const port = await freePort(PREFERRED_PORT)
if (!port) {
  console.error('No free port on this computer. Close other programs and try again.')
  process.exit(1)
}
const url = `http://127.0.0.1:${port}/`

Object.assign(process.env, {
  NODE_ENV: 'production',
  PCE_INSTALLED: '1',
  HOST: '127.0.0.1',
  NITRO_HOST: '127.0.0.1',
  PORT: String(port),
  NITRO_PORT: String(port),
  PROMPTS_DIR: join(appDir, 'prompts'),
  PCE_SAMPLE_DIR: join(appDir, 'sample_data'),
})
process.chdir(appDir)

console.log('Price Change Explainer Extended is starting...')
const server = join(appDir, 'app', 'server', 'index.mjs')
if (!existsSync(server)) {
  console.error(`The program files are missing (${server}). Please reinstall.`)
  process.exit(1)
}
await import(pathToFileURL(server).href)

if (!(await waitForHealth(url, 60))) {
  console.error(`The program did not start. Open ${url} in your browser, or see the log in %APPDATA%\\PriceChangeExplainerExtended\\logs.`)
}
else {
  let page = 'login'
  try {
    const s = await (await fetch(`${url}api/setup`)).json()
    if (s.needed) page = 'setup'
  }
  catch { /* sign-in page */ }
  console.log(`\n  Open ${url} in your browser if it does not open by itself.`)
  console.log('  Keep this window open while you use the program. Close it to stop.\n')
  if (!process.argv.includes('--no-browser')) execFile('cmd.exe', ['/c', 'start', '', `${url}${page}`], { windowsHide: true })
}
