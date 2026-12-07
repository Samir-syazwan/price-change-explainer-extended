// Re-draws docs/architecture.png from docs/architecture.html (developer tool, uses Playwright):
//   node docs/draw-architecture.mjs
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'

const html = fileURLToPath(new URL('./architecture.html', import.meta.url))
const png = fileURLToPath(new URL('./architecture.png', import.meta.url))
const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'msedge' })
const page = await browser.newPage({ viewport: { width: 1500, height: 860 }, deviceScaleFactor: 1.5 })
await page.goto(pathToFileURL(html).href)
await page.screenshot({ path: png })
await browser.close()
console.log('written docs/architecture.png')
