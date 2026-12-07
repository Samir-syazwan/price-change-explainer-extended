// Draws the program icon once (installer/app.png, 256 x 256) from the same price-tag mark the page uses
// (app/components/BrandMark.vue). The .ico made from it is kept in git, so this only runs when the icon changes:
//   node installer/make_icon.mjs        (uses Playwright, a developer tool)
//   python -c "from PIL import Image; Image.open('installer/app.png').save('installer/app.ico', sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])"
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const html = `<html><body style="margin:0;background:transparent">
<div style="width:256px;height:256px;border-radius:56px;background:linear-gradient(135deg,#4f46e5,#2563eb 55%,#0ea5e9);display:grid;place-items:center">
<svg width="176" height="176" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" />
<path d="M11 15V9m0 0-2.5 2.5M11 9l2.5 2.5" />
<circle cx="7.5" cy="7.5" r="1" fill="#fff" stroke="none" />
</svg></div></body></html>`

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'msedge' })
const page = await browser.newPage({ viewport: { width: 256, height: 256 } })
await page.setContent(html)
await page.screenshot({ path: fileURLToPath(new URL('./app.png', import.meta.url)), omitBackground: true })
await browser.close()
console.log('written installer/app.png')
