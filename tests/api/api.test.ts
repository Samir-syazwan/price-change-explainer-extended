// Starts the built server (npm run build first) on a fresh sample database and checks, over HTTP,
// that every route checks the role and that a supplier never reaches another supplier's data.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { importedDb, TEST_PASSWORD } from '../helpers.ts'

const built = existsSync('.output/server/index.mjs')
const PORT = 3290 + Math.floor(Math.random() * 100)
const BASE = `http://127.0.0.1:${PORT}`
let server: ChildProcess
let itemA = ''
let vendorA = ''

async function signIn(username: string) {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: TEST_PASSWORD }) })
  expect(r.status).toBe(200)
  const cookie = r.headers.get('set-cookie')!
  expect(cookie).toMatch(/HttpOnly/i)
  expect(cookie).toMatch(/SameSite=Strict/i)
  return cookie.split(';')[0]!
}

const call = (path: string, cookie?: string, init: RequestInit = {}) =>
  fetch(`${BASE}${path}`, { ...init, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) } })

describe.skipIf(!built)('HTTP API', () => {
  const cookies: Record<string, string> = {}

  beforeAll(async () => {
    await importedDb()
    const { createUser } = await import('../../server/lib/auth.ts')
    const { get, closeDb } = await import('../../server/lib/db.ts')
    // supplier A supplies itemA (MYR price list); supplier B does not supply it
    const pair = get<{ a: string, b: string, item: string }>(
      `SELECT p1.vendor_id AS a, p2.vendor_id AS b, p1.item_id AS item FROM sap_prices p1 JOIN sap_prices p2 ON p1.vendor_id <> p2.vendor_id
       WHERE p1.currency = 'MYR' AND p1.item_id NOT IN (SELECT item_id FROM sap_prices WHERE vendor_id = p2.vendor_id) LIMIT 1`)!
    vendorA = pair.a
    itemA = pair.item
    const sys = { id: null, username: 'test' }
    await createUser({ username: 'supa', display_name: 'A', role: 'supplier', vendor_id: pair.a, password: TEST_PASSWORD }, sys)
    await createUser({ username: 'supb', display_name: 'B', role: 'supplier', vendor_id: pair.b, password: TEST_PASSWORD }, sys)
    await createUser({ username: 'mgr', display_name: 'M', role: 'item_manager', password: TEST_PASSWORD }, sys)
    await createUser({ username: 'proc', display_name: 'P', role: 'procurement', password: TEST_PASSWORD }, sys)
    await createUser({ username: 'adm', display_name: 'Ad', role: 'admin', password: TEST_PASSWORD }, sys)
    closeDb()
    server = spawn(process.execPath, ['.output/server/index.mjs'], {
      env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', NODE_ENV: 'production', LLM_API_KEY: '', OPENAI_API_KEY: '', MAX_DAYS_AHEAD: '100000' },
      stdio: 'ignore',
    })
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`${BASE}/api/health`)).ok) break
      }
      catch { /* not up yet */ }
      await new Promise(r => setTimeout(r, 200))
    }
    for (const u of ['supa', 'supb', 'mgr', 'proc', 'adm']) cookies[u] = await signIn(u)
  })

  afterAll(() => { server?.kill() })

  it('health answers without signing in and says nothing secret', async () => {
    const r = await call('/api/health')
    expect(r.status).toBe(200)
    const j = await r.json()
    expect(j.status).toBe('ok')
    expect(JSON.stringify(j)).not.toMatch(/key|password/i)
  })

  it('sends the security headers', async () => {
    const r = await call('/login')
    expect(r.headers.get('content-security-policy')).toMatch(/default-src 'self'/)
    expect(r.headers.get('x-frame-options')).toBe('DENY')
    expect(r.headers.get('x-content-type-options')).toBe('nosniff')
    expect(r.headers.get('x-request-id')).toBeTruthy()
    expect(r.headers.get('x-powered-by')).toBeNull()
  })

  it('refuses every protected route without a session', async () => {
    for (const p of ['/api/submissions', '/api/supplier/items', '/api/products', '/api/exports', '/api/admin/users', '/api/admin/audit', '/api/import']) {
      expect((await call(p)).status, p).toBe(401)
    }
  })

  it('checks the role on every route', async () => {
    const forbidden: [string, string][] = [
      ['supa', '/api/products'], ['supa', '/api/admin/users'], ['supa', '/api/exports'], ['supa', '/api/import'],
      ['proc', '/api/submissions'], ['proc', '/api/admin/audit'], ['mgr', '/api/admin/users'], ['adm', '/api/supplier/items'],
    ]
    for (const [u, p] of forbidden) expect((await call(p, cookies[u])).status, `${u} ${p}`).toBe(403)
    expect((await call('/api/submissions/1/decision', cookies.supa, { method: 'POST', body: JSON.stringify({ decision: 'approve' }) })).status).toBe(403)
    expect((await call('/api/admin/users', cookies.mgr, { method: 'POST', body: '{}' })).status).toBe(403)
  })

  it('a supplier cannot submit for, see or withdraw another supplier\'s data', async () => {
    const own = await call('/api/submissions', cookies.supa, { method: 'POST', body: JSON.stringify({ item_id: itemA, price: '1.2345', currency: 'MYR', per: 1, effective_date: '2099-01-01', reason: 'Resin price up 5% (maker notice)' }) })
    expect(own.status).toBe(201)
    const { id } = await own.json()
    const other = await call('/api/submissions', cookies.supb, { method: 'POST', body: JSON.stringify({ item_id: itemA, price: '1', currency: 'MYR', per: 1, effective_date: '2099-01-01', reason: 'Trying another supplier item' }) })
    expect(other.status).toBe(403)
    const listB = await (await call('/api/submissions', cookies.supb)).json()
    expect(listB.submissions).toEqual([])
    expect((await call(`/api/submissions/${id}/withdraw`, cookies.supb, { method: 'POST' })).status).toBe(404)
    // the vendor filter cannot be set from the request
    const sneaky = await (await call(`/api/submissions?vendorId=${vendorA}&vendor_id=${vendorA}`, cookies.supb)).json()
    expect(sneaky.submissions).toEqual([])
  })

  it('checks input on the server and answers in plain words', async () => {
    const r = await call('/api/submissions', cookies.supa, { method: 'POST', body: JSON.stringify({ item_id: itemA, price: '-5', currency: 'MYR', per: 7, effective_date: 'tomorrow', reason: 'x' }) })
    expect(r.status).toBe(400)
    const j = await r.json()
    expect(Object.keys(j.data.fields)).toEqual(expect.arrayContaining(['price', 'per', 'effective_date', 'reason']))
  })

  it('refuses a change sent from another site', async () => {
    const r = await call('/api/auth/logout', cookies.supa, { method: 'POST', headers: { origin: 'https://evil.example' } })
    expect(r.status).toBe(403)
  })

  it('item manager approves; procurement sees the new cost and gets an answer without AI when no key is set', async () => {
    const list = await (await call('/api/submissions?status=pending', cookies.mgr)).json()
    const s = list.submissions[0]
    expect((await call(`/api/submissions/${s.id}/decision`, cookies.mgr, { method: 'POST', body: JSON.stringify({ decision: 'approve' }) })).status).toBe(200)
    const products = await (await call('/api/products?date=2099-02-01', cookies.proc)).json()
    const changed = products.products.find((p: { change: string }) => p.change !== '0.0000')
    expect(changed).toBeTruthy()
    const ex = await (await call(`/api/products/${changed.product_id}/explain`, cookies.proc, { method: 'POST', body: JSON.stringify({ date: '2099-02-01' }) })).json()
    expect(ex.answer.meta.mode).toBe('fallback')
    const reasons = [...ex.answer.themes, ...ex.answer.unexplained].flatMap((t: { reasons: { reason: string | null }[] }) => t.reasons.map(r => r.reason))
    expect(reasons).toContain('Resin price up 5% (maker notice)')
  })

  it('the administrator sees the audit trail', async () => {
    const j = await (await call('/api/admin/audit', cookies.adm)).json()
    expect(j.total).toBeGreaterThan(5)
    expect(j.actions).toEqual(expect.arrayContaining(['login', 'submission_created', 'submission_approved']))
  })

  it('the setup page is closed on a server', async () => {
    expect((await (await call('/api/setup')).json()).needed).toBe(false)
    expect((await call('/api/setup', undefined, { method: 'POST', body: JSON.stringify({ username: 'evil', display_name: 'E', password: 'x'.repeat(14) }) })).status).toBe(403)
  })
})
