// Load test (PR-16): 20 people using the system at the same time for 30 seconds, then the response times.
//   LOADTEST_USER=<procurement user> LOADTEST_PASSWORD=<its password> npm run load-test -- http://localhost:3000
// Each simulated person repeatedly opens the product list, a product's detail on a later date, and the health page,
// with LOADTEST_THINK_MS (default 1000 ms) between clicks: far faster than a real person, who reads each page.
// No AI calls (they cost money and depend on the AI service, not on this system).
const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
const users = Number(process.env.LOADTEST_USERS ?? 20)
const seconds = Number(process.env.LOADTEST_SECONDS ?? 30)
const think = Number(process.env.LOADTEST_THINK_MS ?? 1000)
const pause = () => new Promise(r => setTimeout(r, think * (0.5 + Math.random())))
const username = process.env.LOADTEST_USER
const password = process.env.LOADTEST_PASSWORD
if (!username || !password) {
  console.error('Set LOADTEST_USER and LOADTEST_PASSWORD (a procurement or item manager account on a TEST system).')
  process.exit(2)
}

const started = Date.now()
const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
if (!login.ok) {
  console.error(`Sign-in failed: ${login.status}`)
  process.exit(1)
}
const cookie = login.headers.get('set-cookie')!.split(';')[0]!
const products = (await (await fetch(`${base}/api/products`, { headers: { cookie } })).json()).products as { product_id: string }[]
const dates = ['2027-01-01', '2027-03-01', '2027-06-30']

const times: Record<string, number[]> = { list: [], detail: [], health: [] }
let errors = 0
const end = Date.now() + seconds * 1000

async function timed(kind: string, url: string) {
  const t = performance.now()
  try {
    const r = await fetch(url, { headers: { cookie } })
    await r.arrayBuffer()
    if (!r.ok) errors++
  }
  catch {
    errors++
  }
  times[kind]!.push(performance.now() - t)
}

async function person(n: number) {
  let i = n
  while (Date.now() < end) {
    const date = dates[i % dates.length]
    await timed('list', `${base}/api/products?date=${date}`)
    await pause()
    await timed('detail', `${base}/api/products/${products[i % products.length]!.product_id}?date=${date}`)
    await pause()
    await timed('health', `${base}/api/health`)
    await pause()
    i++
  }
}

console.log(`${users} people for ${seconds} s against ${base} ...`)
await Promise.all(Array.from({ length: users }, (_, n) => person(n)))

const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]! : 0
}
const all = Object.values(times).flat()
console.log('\n| Request | Count | Median ms | p95 ms | Max ms |\n| --- | --- | --- | --- | --- |')
for (const [k, xs] of [...Object.entries(times), ['all', all] as const]) {
  console.log(`| ${k} | ${xs.length} | ${q(xs, 0.5).toFixed(0)} | ${q(xs, 0.95).toFixed(0)} | ${Math.max(...xs).toFixed(0)} |`)
}
console.log(`\nRequests per second: ${(all.length / ((Date.now() - started) / 1000)).toFixed(1)}. Errors: ${errors}.`)
const target = Number(process.env.LOADTEST_P95_MS ?? 1000)
const pass = q(all, 0.95) <= target && errors === 0
console.log(pass ? `PASS: p95 within ${target} ms and no errors.` : `FAIL: p95 above ${target} ms or errors.`)
process.exit(pass ? 0 : 1)
