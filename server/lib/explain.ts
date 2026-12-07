// The AI answer for procurement (PR-12), with every claim checked against the data. Same design as Scenario 1:
//   1. compare.ts has done all the arithmetic.
//   2. buildAiInput() keeps only what the AI needs and gives every price change an id (S12 = submission 12).
//   3. The AI groups the reasons into themes and writes short text. It cites ids only; it never calculates.
//   4. validate() checks the reply: unknown ids removed, blank reasons cannot explain anything, every change covered,
//      numbers must come from the data, quoted words must exist in a reason.
//   5. assemble() builds the final answer: the supplier's words, who sent them and when, and the MYR per theme come
//      from the data, never from the AI.
//   6. No key, too slow, an error, the per-user limit or the daily budget: a rule-based answer instead.
// Every call is recorded (ai_calls table: tokens, cost, time; logs/ai_calls.jsonl: input and output). Never the key.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import Decimal from 'decimal.js'
import type { Comparison, PriceEvent } from './compare.ts'
import { get, now, run } from './db.ts'
import { log } from './log.ts'
import { allow } from './ratelimit.ts'
import { logDir, numberSetting, setting } from './settings.ts'

export const PROMPT_VERSION = 'explain_v1'
const MAX_REASON_CHARS = 300
const SUSPICIOUS = /ignore (all|any|previous|the)|instruction|system prompt|you are (now|an?)|assistant|disregard|reveal|<\s*\/?\s*(script|system)|forget (the|all|your)/i

export class LLMError extends Error {}

export type Llm = ((system: string, user: string) => Promise<{ text: string, usage: { input_tokens?: number, output_tokens?: number } }>) & { model?: string }

export function promptText(): string {
  const dir = setting('PROMPTS_DIR') ? resolve(setting('PROMPTS_DIR')!) : resolve('prompts')
  return readFileSync(join(dir, `${PROMPT_VERSION}.md`), 'utf8')
}

// ----- 1. what the AI may see -----------------------------------------------------------------------------------

export function sanitizeReason(text: string | null): { text: string | null, flags: string[] } {
  if (text === null) return { text: null, flags: [] }
  const flags: string[] = []
  // eslint-disable-next-line no-control-regex
  let clean = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
  if (clean.length > MAX_REASON_CHARS) {
    clean = `${clean.slice(0, MAX_REASON_CHARS)}...`
    flags.push('reason was cut to 300 characters')
  }
  if (SUSPICIOUS.test(clean)) flags.push('reason contains text that looks like an instruction; treated as data only')
  return { text: clean, flags }
}

export function buildAiInput(c: Comparison) {
  const idMap = new Map<string, PriceEvent>()
  for (const e of c.events) {
    const s = sanitizeReason(e.reason)
    idMap.set(e.id, { ...e, flags: [...e.flags, ...s.flags] })
  }
  const payload = {
    product_id: c.product_id, product: c.description, currency: 'MYR',
    last_year_material_cost: c.last_year.material_cost, today_material_cost: c.today.material_cost,
    today_costing_date: c.today.costing_date, date: c.date, material_cost_on_date: c.on_date.material_cost,
    change: c.change, change_pct: c.change_pct, effects: c.effects,
    items: c.items.filter(i => i.direction !== 'same').map(i => ({
      item_id: i.item_id, description: i.description, direction: i.direction, change_myr: i.delta,
      share_of_change_pct: i.share_of_change_pct, unit_cost_today: i.unit_today, unit_cost_on_date: i.unit_on_date,
      effects: i.effects, flags: i.flags,
      suppliers: i.suppliers.filter(s => s.event_id || s.effects.exchange_rate !== '0.0000' || s.flags.length).map(s => ({
        supplier: s.vendor_name, currency: s.currency, exchange_rate_myr: s.effects.exchange_rate, flags: s.flags,
        events: s.event_id ? [idMap.get(s.event_id)].map(e => ({
          id: e!.id, effective_date: e!.effective_date, change_pct: e!.change_pct, myr_effect: e!.myr_effect,
          reason: sanitizeReason(e!.reason).text, reason_status: e!.reason_status, flags: e!.flags,
        })) : [],
      })),
    })),
    pending_submissions: c.pending.length,
    product_flags: c.flags,
  }
  return { payload, idMap }
}

// ----- 2. calling the model -------------------------------------------------------------------------------------

export function defaultLlm(model?: string): Llm | null {
  const provider = (setting('LLM_PROVIDER', 'openai') ?? 'openai').toLowerCase()
  const key = setting('LLM_API_KEY')
  const name = model ?? setting('LLM_MODEL', 'gpt-6-luna')
  if (provider === 'none' || provider === 'off' || !key || !name) return null
  if (provider !== 'openai') throw new LLMError(`LLM_PROVIDER '${provider}' is not supported (use 'openai')`)
  // PR-15: the answer finishes in 30 seconds or falls back, so by default one try of at most 30 seconds.
  const timeout = numberSetting('LLM_TIMEOUT_SECONDS', 30) * 1000
  const retries = Number(setting('LLM_MAX_RETRIES', '0'))
  const llm: Llm = async (system, user) => {
    const { default: OpenAI } = await import('openai')
    const client = new OpenAI({ apiKey: key, timeout, maxRetries: Number.isFinite(retries) ? retries : 2 })
    const r = await client.chat.completions.create({
      model: name,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      response_format: { type: 'json_object' },
    })
    return { text: r.choices[0]?.message?.content ?? '', usage: { input_tokens: r.usage?.prompt_tokens, output_tokens: r.usage?.completion_tokens } }
  }
  llm.model = name
  return llm
}

// ----- 3. checking the reply ------------------------------------------------------------------------------------

function numbersIn(x: unknown, found = new Set<string>()): Set<string> {
  if (typeof x === 'number') {
    for (const v of [x, Math.abs(x)]) {
      for (let d = 0; d < 5; d++) {
        const s = v.toFixed(d)
        found.add(s)
        found.add(s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s)
      }
    }
  }
  else if (typeof x === 'string') {
    for (const m of x.match(/\d+(?:\.\d+)?/g) ?? []) {
      found.add(m)
      // "0.1074" may be written "0.11", "+0.1074" or "0.107"; a number in the data written with fewer decimals is fine.
      if (m.includes('.')) {
        const n = Number(m)
        for (let d = 0; d < 5; d++) {
          const s = n.toFixed(d)
          found.add(s)
          found.add(s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s)
        }
      }
    }
  }
  else if (Array.isArray(x)) x.forEach(v => numbersIn(v, found))
  else if (x && typeof x === 'object') Object.values(x).forEach(v => numbersIn(v, found))
  return found
}

export interface Answer {
  headline: string
  themes: { theme: string, explanation: string, reason_ids: string[] }[]
  exchange_rate_note: string
  unexplained: { item_id: string, reason_ids: string[], note: string }[]
  data_warnings: string[]
  pending_note: string
}

export function validate(ai: unknown, payload: object, idMap: Map<string, PriceEvent>): { answer: Answer, problems: string[] } {
  if (!ai || typeof ai !== 'object' || Array.isArray(ai)) throw new LLMError('reply is not a JSON object')
  const a = ai as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? '' : String(v).trim())
  const problems: string[] = []
  const out: Answer = {
    headline: str(a.headline), exchange_rate_note: str(a.exchange_rate_note), pending_note: str(a.pending_note),
    data_warnings: (Array.isArray(a.data_warnings) ? a.data_warnings : []).map(str).filter(Boolean),
    themes: [], unexplained: [],
  }
  if (!out.headline) problems.push('AI gave no headline')
  const used = new Set<string>()
  const takeIds = (ids: unknown, where: string) => {
    const keep: string[] = []
    for (const raw of Array.isArray(ids) ? ids : []) {
      const id = str(raw)
      if (!idMap.has(id)) problems.push(`${where}: reason id ${id} does not exist; removed`)
      else if (used.has(id)) problems.push(`${where}: reason id ${id} used twice; kept the first use`)
      else {
        used.add(id)
        keep.push(id)
      }
    }
    return keep
  }
  const noReason = (id: string) => ['blank', 'pending'].includes(idMap.get(id)!.reason_status)
  for (const t of Array.isArray(a.themes) ? a.themes : []) {
    if (!t || typeof t !== 'object') continue
    const theme = t as Record<string, unknown>
    const ids = takeIds(theme.reason_ids, `theme '${str(theme.theme)}'`)
    const blank = ids.filter(noReason)
    for (const id of blank) problems.push(`theme '${str(theme.theme)}': ${id} has no reason; moved to unexplained`)
    if (blank.length) out.unexplained.push({ item_id: idMap.get(blank[0]!)!.item_id, reason_ids: blank, note: 'no reason given' })
    const kept = ids.filter(id => !blank.includes(id))
    if (kept.length) out.themes.push({ theme: str(theme.theme) || 'Other', explanation: str(theme.explanation), reason_ids: kept })
  }
  for (const u of Array.isArray(a.unexplained) ? a.unexplained : []) {
    if (!u || typeof u !== 'object') continue
    const un = u as Record<string, unknown>
    const ids = takeIds(un.reason_ids, 'unexplained')
    out.unexplained.push({ item_id: str(un.item_id), reason_ids: ids, note: str(un.note) })
  }
  // Ids the AI set aside in its warnings are covered, but explain nothing.
  const warned = new Set(out.data_warnings.flatMap(w => w.match(/\b[SP]\d+\b/g) ?? []))
  for (const id of warned) {
    if (idMap.has(id) && !used.has(id)) {
      used.add(id)
      out.unexplained.push({ item_id: idMap.get(id)!.item_id, reason_ids: [id], note: 'reason is not reliable; see the warnings' })
    }
  }
  // Every price change must be covered.
  for (const [id, e] of idMap) {
    if (!used.has(id)) {
      out.unexplained.push({ item_id: e.item_id, reason_ids: [id], note: 'not mentioned by the AI; see the original reason' })
      problems.push(`${id} (${e.supplier}, ${e.item}) was not covered by the AI; added by code`)
    }
  }
  // Numbers must come from the data; quoted words must exist in a reason.
  const allowed = numbersIn(payload)
  for (const y of ['2025', '2026', '2027', '2028']) allowed.add(y)
  const texts = [out.headline, out.exchange_rate_note, out.pending_note, ...out.data_warnings, ...out.themes.map(t => t.explanation), ...out.unexplained.map(u => u.note)]
  const reasons = [...idMap.values()].map(e => (e.reason ?? '').toLowerCase())
  for (const text of texts) {
    for (const num of text.match(/(?<![\w.])\d+(?:\.\d+)?(?!\w)/g) ?? []) {
      if (!allowed.has(num) && !(/^\d+$/.test(num) && Number(num) <= 31)) problems.push(`number ${num} in the AI text is not in the data: "${text.slice(0, 80)}"`)
    }
    for (const m of text.matchAll(/["“']([^"”']{4,})["”']/g)) {
      if (!reasons.some(r => r.includes(m[1]!.toLowerCase().trim()))) problems.push(`quoted words "${m[1]}" are not in any reason`)
    }
  }
  return { answer: out, problems }
}

// ----- 4. the answer without AI ---------------------------------------------------------------------------------

const THEME_RULES: [string, RegExp][] = [
  ['Raw materials', /alumin|alu\b|steel|nickel|copper|metal|resin|\bpp\b|plastic|oil|petrochem|raw|ingot|material/i],
  ['Labour and wages', /labo|wage|gaji|worker|salary/i],
  ['Import duty and tariffs', /duty|tariff|import|trade/i],
  ['Freight and shipping', /freight|shipping|container|red sea|ocean|sea /i],
  ['Supplier exchange-rate adjustments', /exchange|\bfx\b|rmb|usd|eur|currency|stronger|weaker/i],
  ['Discounts and promotions', /discount|promo|competitive|volume|better price|commitment/i],
  ['General or annual adjustment', /annual|yearly|inflation|general|revision|increment|across the board|adjustment/i],
]

export function ruleTheme(reason: string | null): string {
  for (const [theme, re] of THEME_RULES) if (re.test(reason ?? '')) return theme
  return 'Other reasons'
}

export function fallbackAnswer(payload: { change: string, change_pct: string | null, effects: Comparison['effects'], pending_submissions: number }, idMap: Map<string, PriceEvent>, why: string): Answer {
  const themes = new Map<string, string[]>()
  const unexplained: Answer['unexplained'] = []
  for (const [id, e] of idMap) {
    if (['blank', 'pending'].includes(e.reason_status)) unexplained.push({ item_id: e.item_id, reason_ids: [id], note: 'no reason given' })
    else themes.set(ruleTheme(e.reason), [...(themes.get(ruleTheme(e.reason)) ?? []), id])
  }
  const sign = (v: string) => (v.startsWith('-') ? v : `+${v}`)
  const fx = payload.effects.exchange_rate
  return {
    headline: `Material cost changes by MYR ${sign(payload.change)}${payload.change_pct !== null ? ` (${sign(payload.change_pct)}%)` : ''}. Automatic summary without AI (${why}): reasons grouped by keywords.`,
    themes: [...themes].map(([theme, ids]) => ({ theme, explanation: 'Grouped by keywords in the supplier reasons.', reason_ids: ids })),
    exchange_rate_note: fx !== '0.0000' ? `Exchange-rate movements account for MYR ${sign(fx)}; suppliers did not change these prices in their own currency.` : '',
    unexplained,
    data_warnings: [],
    pending_note: payload.pending_submissions ? `${payload.pending_submissions} submitted price(s) are still waiting for a decision and are not counted.` : '',
  }
}

// ----- 5. the final answer --------------------------------------------------------------------------------------

export function assemble(c: Comparison, idMap: Map<string, PriceEvent>, answer: Answer) {
  const reasons = (ids: string[]) => ids.map(id => idMap.get(id)!)
  const sum = (rs: PriceEvent[]) => rs.reduce((a, r) => a.plus(r.myr_effect), new Decimal(0)).toFixed(4)
  const themes = answer.themes.map(t => ({ theme: t.theme, explanation: t.explanation, myr: sum(reasons(t.reason_ids)), reasons: reasons(t.reason_ids) }))
    .sort((x, y) => Math.abs(Number(y.myr)) - Math.abs(Number(x.myr)))
  const checked: string[] = []
  for (const e of idMap.values()) for (const f of e.flags) checked.push(`${e.item_id} ${e.item}, ${e.supplier}: ${f} (${e.source})`)
  for (const i of c.items) {
    for (const f of i.flags) checked.push(`${i.item_id} ${i.description}: ${f}`)
    for (const s of i.suppliers) for (const f of s.flags) checked.push(`${i.item_id} ${i.description}, ${s.vendor_name}: ${f}`)
  }
  for (const f of c.flags) checked.push(f)
  return {
    headline: answer.headline,
    themes,
    exchange_rate: { myr: c.effects.exchange_rate, note: answer.exchange_rate_note },
    unexplained: answer.unexplained.map(u => ({ item_id: u.item_id, note: u.note, reasons: reasons(u.reason_ids), myr: sum(reasons(u.reason_ids)) })),
    ai_data_warnings: answer.data_warnings,
    checked_warnings: [...new Set(checked)],
    pending_note: answer.pending_note,
  }
}

// ----- 6. the whole thing ---------------------------------------------------------------------------------------

const KEYLIKE = /\b(sk|key|api[_-]?key)[-_A-Za-z0-9*]{6,}/gi

export function redact(text: string): string {
  const key = setting('LLM_API_KEY')
  let t = key ? text.split(key).join('****') : text
  t = t.replace(KEYLIKE, '****')
  return t
}

export function friendlyError(e: unknown): string {
  const err = e as { name?: string, status?: number, message?: string, constructor?: { name?: string } }
  const name = err?.constructor?.name ?? err?.name ?? ''
  const msg = String(err?.message ?? e)
  if (e instanceof LLMError) return msg
  if (err?.status === 401 || /Authentication/.test(name)) return 'the AI service rejected the key'
  if (/Timeout/i.test(name) || /timed? ?out/i.test(msg)) return 'the AI service did not answer in time'
  if (err?.status === 429 || /RateLimit/.test(name)) return 'the AI service is busy or out of credit'
  if (err?.status === 404 || /NotFound/.test(name)) return 'the AI model name was not found'
  if (e instanceof SyntaxError) return 'the AI reply was not valid JSON'
  if (/Connection/i.test(name)) return 'the AI service could not be reached'
  return `the AI call failed (${name || 'error'})`
}

function costUsd(usage: { input_tokens?: number, output_tokens?: number }): string | null {
  const pin = setting('LLM_PRICE_INPUT_PER_M')
  const pout = setting('LLM_PRICE_OUTPUT_PER_M')
  if (!pin || !pout || usage.input_tokens === undefined || usage.output_tokens === undefined) return null
  return new Decimal(usage.input_tokens).div(1e6).mul(pin).plus(new Decimal(usage.output_tokens).div(1e6).mul(pout)).toDecimalPlaces(6).toString()
}

/** Today's AI spend (UTC day), from the call log. */
export function spentToday(): Decimal {
  const rows = get<{ total: string | null }>('SELECT SUM(CAST(cost_usd AS REAL)) AS total FROM ai_calls WHERE at >= ?', `${now().slice(0, 10)}T00:00:00`)
  return new Decimal(rows?.total ?? 0)
}

export async function explain(c: Comparison, opts: { userId?: number | null, llm?: Llm | null, logCall?: boolean, requestId?: string } = {}) {
  const { payload, idMap } = buildAiInput(c)
  let llm: Llm | null | undefined = opts.llm
  let setupError = 'no AI key configured'
  if (llm === undefined) {
    try {
      llm = defaultLlm()
    }
    catch (e) {
      llm = null
      setupError = (e as Error).message
    }
  }
  const model = llm?.model ?? 'none'
  const started = performance.now()
  let raw: string | null = null
  let usage: { input_tokens?: number, output_tokens?: number } = {}
  let problems: string[] = []
  let mode: 'ai' | 'fallback' | 'no_change' = 'ai'
  let why = ''
  let detail: string | null = null
  let answer: Answer
  try {
    if (!idMap.size && c.change === '0.0000') {
      mode = 'no_change'
      answer = { headline: `No change: the material cost on ${c.date} is the same as today (MYR ${c.today.material_cost}).`, themes: [], exchange_rate_note: '', unexplained: [], data_warnings: [], pending_note: c.pending.length ? `${c.pending.length} submitted price(s) are still waiting for a decision and are not counted.` : '' }
    }
    else {
      if (!llm) throw new LLMError(setupError)
      if (opts.userId && !allow(`ai:${opts.userId}`, numberSetting('AI_LIMIT_PER_HOUR', 30), 3600_000)) {
        throw new LLMError('you asked for many AI answers in the last hour; the limit resets within the hour')
      }
      const budget = numberSetting('AI_DAILY_BUDGET_USD', 2)
      if (spentToday().gte(budget)) throw new LLMError(`today's AI budget of USD ${budget} is used up`)
      const r = await llm(promptText(), `PRODUCT_DATA:\n${JSON.stringify(payload)}`)
      raw = r.text
      usage = r.usage
      const v = validate(JSON.parse(raw), payload, idMap)
      answer = v.answer
      problems = v.problems
    }
  }
  catch (e) {
    mode = 'fallback'
    why = friendlyError(e)
    detail = redact(`${(e as Error)?.name ?? 'Error'}: ${(e as Error)?.message ?? e}`).slice(0, 300)
    answer = fallbackAnswer(payload, idMap, why)
  }
  const seconds = Math.round((performance.now() - started) / 10) / 100
  const cost = costUsd(usage)
  const result = {
    ...assemble(c, idMap, answer),
    meta: { mode, model, prompt_version: PROMPT_VERSION, fallback_reason: why || null, validation_problems: problems, seconds, usage, cost_usd: cost },
  }
  if (opts.logCall !== false && mode !== 'no_change') {
    run(`INSERT INTO ai_calls (at, user_id, product_id, model, prompt_version, mode, fallback_reason, input_tokens, output_tokens, cost_usd, seconds)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, now(), opts.userId ?? null, c.product_id, model, PROMPT_VERSION, mode, why || null,
    usage.input_tokens ?? null, usage.output_tokens ?? null, cost, seconds)
    try {
      mkdirSync(logDir(), { recursive: true })
      appendFileSync(join(logDir(), 'ai_calls.jsonl'), `${JSON.stringify({ time: now(), request_id: opts.requestId ?? null, product_id: c.product_id, date: c.date,
        model, prompt_version: PROMPT_VERSION, mode, fallback_reason: why || null, error_detail: detail, seconds, usage, cost_usd: cost,
        validation_problems: problems, input: payload, output: raw })}\n`)
    }
    catch (e) {
      log('warn', 'could not write the AI call log', { error: (e as Error).message })
    }
  }
  return result
}
