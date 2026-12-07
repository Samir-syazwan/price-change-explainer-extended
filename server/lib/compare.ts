// Re-cost one product on a chosen date and explain the difference with numbers only (no AI here).
//
//   last year   = the frozen cost on the old product BOM sheet (context)
//   today       = SAP's costed BOM, re-built by the same rule (import check: exact)
//   on the date = the same rule on the chosen date, with approved supplier submissions
//
// The change today -> on the date is split per item and supplier into effects:
//   supplier price  : the supplier's own price change, at today's exchange rate
//   exchange rate   : the same foreign-currency price, worth more or less in MYR
//   supplier mix    : a supplier joined or left the item in SAP (the average is over different suppliers)
//   rounding        : SAP rounds unit costs to 5 and line values to 4 decimals
// The four effects always add up to the change exactly.
import Decimal from 'decimal.js'
import { productCost, type CostingData, type PriceSource } from './costing.ts'
import { all, get } from './db.ts'
import { classifyReason, type ReasonStatus } from './excel.ts'
import { loadCostingData } from './importer.ts'

const D = (v: Decimal.Value) => new Decimal(v)
const s4 = (v: Decimal) => v.toDecimalPlaces(4).toFixed(4)

export interface PriceEvent {
  id: string                        // S12 = approved submission 12; P3 = a price change with no submission
  item_id: string
  item: string
  vendor_id: string
  supplier: string
  currency: string
  old_price: string | null
  new_price: string
  per: number
  effective_date: string
  change_pct: string | null
  myr_effect: string                // supplier price effect on the product (MYR)
  reason: string | null
  reason_status: ReasonStatus
  submitted_at: string | null
  approved_at: string | null
  source: string                    // where the price and reason come from
  flags: string[]
}

interface SupplierLine {
  vendor_id: string
  vendor_name: string
  currency: string | null
  today: { price: string, per: number, currency: string, effective_date: string, rate: string | null, myr_per_unit: string | null, source: string } | null
  on_date: { price: string, per: number, currency: string, effective_date: string, rate: string | null, myr_per_unit: string | null, source: string } | null
  effects: { supplier_price: string, exchange_rate: string }
  event_id: string | null
  flags: string[]
}

function sourceText(s: PriceSource): string {
  if (s.type === 'submission') return `approved submission ${s.submission_id}`
  return s.ref
}

export function compareProduct(productId: string, date: string, data: CostingData = loadCostingData()) {
  const product = get<{ product_id: string, description: string, sap_material_cost: string | null, sap_costing_date: string, old_material_cost: string | null, old_costing_date: string | null, old_source: string | null }>(
    'SELECT * FROM products WHERE product_id = ?', productId)
  if (!product) return null
  const bom = all<{ item_no: string, item_id: string, qty: string, sap_unit_cost: string | null, old_unit_cost: string | null, description: string | null }>(
    `SELECT b.item_no, b.item_id, b.qty, b.sap_unit_cost, b.old_unit_cost, i.description FROM bom_lines b LEFT JOIN items i ON i.item_id = b.item_id
     WHERE b.product_id = ? ORDER BY b.item_no`, productId)
  const vendorNames = new Map(all<{ vendor_id: string, name: string }>('SELECT vendor_id, name FROM vendors').map(v => [v.vendor_id, v.name]))
  const baseDate = product.sap_costing_date
  const base = productCost({ ...data, approved: [] }, bom, baseDate, false)
  const target = productCost(data, bom, date, true)

  const productFlags: string[] = []
  if (product.sap_material_cost && D(product.sap_material_cost).minus(base.material_cost).abs().gt('0.0001')) {
    productFlags.push(`re-built cost today (${base.material_cost}) differs from SAP's costed BOM (${product.sap_material_cost}); the comparison starts from the re-built cost`)
  }
  if (date < baseDate) productFlags.push(`the chosen date is before SAP's costing date ${baseDate}`)

  const events: PriceEvent[] = []
  let pn = 0
  const totals = { supplier_price: D(0), exchange_rate: D(0), supplier_mix: D(0), rounding: D(0) }

  const items = bom.map((line, i) => {
    const b = base.lines[i]!
    const t = target.lines[i]!
    const qty = D(line.qty)
    const bVal = b.value ? D(b.value) : D(0)
    const tVal = t.value ? D(t.value) : D(0)
    const delta = tVal.minus(bVal)
    const bCounted = b.suppliers.filter(s => s.myr_per_unit !== null)
    const tCounted = t.suppliers.filter(s => s.myr_per_unit !== null)
    const avg = (xs: typeof bCounted) => xs.length ? xs.reduce((a, s) => a.plus(s.myr_per_unit!), D(0)).div(xs.length) : D(0)
    const exact = qty.mul(avg(tCounted).minus(avg(bCounted)))
    const n = tCounted.length || 1

    const vendors = [...new Set([...b.suppliers, ...t.suppliers].map(s => s.vendor_id))]
    let priceSum = D(0)
    let fxSum = D(0)
    const suppliers: SupplierLine[] = vendors.map((v) => {
      const sb = b.suppliers.find(s => s.vendor_id === v)
      const st = t.suppliers.find(s => s.vendor_id === v)
      const flags = [...new Set([...(sb?.flags ?? []), ...(st?.flags ?? [])])]
      let price = D(0)
      let fx = D(0)
      if (sb?.myr_per_unit && st?.myr_per_unit && sb.rate && st.rate) {
        const p0 = D(sb.price).div(sb.per)
        const p1 = D(st.price).div(st.per)
        if (sb.currency === st.currency) {
          price = p1.minus(p0).mul(sb.rate).div(n).mul(qty)
          fx = p1.mul(D(st.rate).minus(sb.rate)).div(n).mul(qty)
        }
        else {
          price = D(st.myr_per_unit).minus(sb.myr_per_unit).div(n).mul(qty)
          flags.push(`currency changed from ${sb.currency} to ${st.currency}: the whole change is shown as a price change`)
        }
      }
      priceSum = priceSum.plus(price)
      fxSum = fxSum.plus(fx)
      if (!sb && st) flags.push(`joined this item in SAP on or before ${date}`)
      if (sb && !st) flags.push(`no longer in this item in SAP on ${date}`)

      let eventId: string | null = null
      const changed = sb && st && (sb.price !== st.price || sb.per !== st.per || sb.currency !== st.currency || sb.effective_date !== st.effective_date)
      if (st && changed) {
        const pctChange = sb && sb.currency === st.currency
          ? D(st.price).div(st.per).minus(D(sb.price).div(sb.per)).div(D(sb.price).div(sb.per)).mul(100).toDecimalPlaces(2).toString()
          : null
        const sub = st.source.type === 'submission' ? data.approved.find(a => a.id === (st.source as { submission_id: number }).submission_id) : undefined
        eventId = sub ? `S${sub.id}` : `P${++pn}`
        events.push({
          id: eventId, item_id: line.item_id, item: line.description ?? line.item_id, vendor_id: v, supplier: vendorNames.get(v) ?? v,
          currency: st.currency, old_price: sb ? sb.price : null, new_price: st.price, per: st.per, effective_date: st.effective_date,
          change_pct: pctChange, myr_effect: s4(price),
          reason: sub ? sub.reason : null, reason_status: sub ? classifyReason(sub.reason) : 'blank',
          submitted_at: sub?.submitted_at ?? null, approved_at: sub?.decided_at ?? null,
          source: sourceText(st.source), flags: [...flags],
        })
      }
      const view = (s: typeof sb) => s
        ? { price: s.price, per: s.per, currency: s.currency, effective_date: s.effective_date, rate: s.rate, myr_per_unit: s.myr_per_unit ? D(s.myr_per_unit).toDecimalPlaces(5).toFixed(5) : null, source: sourceText(s.source) }
        : null
      return { vendor_id: v, vendor_name: vendorNames.get(v) ?? v, currency: (st ?? sb)?.currency ?? null, today: view(sb), on_date: view(st),
        effects: { supplier_price: s4(price), exchange_rate: s4(fx) }, event_id: eventId, flags }
    })
    const mix = exact.minus(priceSum).minus(fxSum)
    const rounding = delta.minus(exact)
    totals.supplier_price = totals.supplier_price.plus(priceSum)
    totals.exchange_rate = totals.exchange_rate.plus(fxSum)
    totals.supplier_mix = totals.supplier_mix.plus(mix)
    totals.rounding = totals.rounding.plus(rounding)
    return {
      item_no: line.item_no, item_id: line.item_id, description: line.description ?? line.item_id, qty: line.qty,
      unit_last_year: line.old_unit_cost, unit_today: b.unit_cost, unit_on_date: t.unit_cost,
      value_today: b.value, value_on_date: t.value, delta: s4(delta),
      direction: delta.gt(0) ? 'up' : delta.lt(0) ? 'down' : 'same',
      effects: { supplier_price: s4(priceSum), exchange_rate: s4(fxSum), supplier_mix: s4(mix), rounding: s4(rounding) },
      flags: [...new Set([...b.flags, ...t.flags])],
      suppliers,
    }
  })

  const change = D(target.material_cost).minus(base.material_cost)
  // Effects are added unrounded and shown to 4 decimals; any rounding left over goes to "rounding" so they add up.
  const eff = {
    supplier_price: s4(totals.supplier_price), exchange_rate: s4(totals.exchange_rate), supplier_mix: s4(totals.supplier_mix),
    rounding: '0.0000',
  }
  eff.rounding = s4(change.minus(eff.supplier_price).minus(eff.exchange_rate).minus(eff.supplier_mix))
  const totalAbs = items.reduce((a, it) => a.plus(D(it.delta).abs()), D(0))

  // Submissions still waiting for a decision are not counted, but procurement should know about them.
  const itemIds = [...new Set(bom.map(l => l.item_id))]
  const pending = itemIds.length
    ? all<{ id: number, item_id: string, vendor_name: string, price: string, currency: string, per: number, effective_date: string, change_pct: string | null }>(
        `SELECT s.id, s.item_id, v.name AS vendor_name, s.price, s.currency, s.per, s.effective_date, s.change_pct FROM submissions s
         LEFT JOIN vendors v ON v.vendor_id = s.vendor_id WHERE s.status = 'pending' AND s.effective_date <= ? AND s.item_id IN (${itemIds.map(() => '?').join(',')})
         ORDER BY s.effective_date`, date, ...itemIds)
    : []

  return {
    product_id: product.product_id,
    description: product.description,
    date,
    last_year: { material_cost: product.old_material_cost, costing_date: product.old_costing_date, source: product.old_source },
    today: { material_cost: base.material_cost, sap_material_cost: product.sap_material_cost, costing_date: baseDate, source: 'SAP costed BOM (re-built from SAP prices and the price lists)' },
    on_date: { material_cost: target.material_cost, costing_date: date, source: 'SAP prices and price lists, with approved submissions up to this date' },
    change: s4(change),
    change_pct: D(base.material_cost).isZero() ? null : change.div(base.material_cost).mul(100).toDecimalPlaces(2).toString(),
    change_vs_last_year: product.old_material_cost ? s4(D(target.material_cost).minus(product.old_material_cost)) : null,
    effects: eff,
    items: items.map(it => ({ ...it, share_of_change_pct: totalAbs.isZero() ? '0' : D(it.delta).abs().div(totalAbs).mul(100).toDecimalPlaces(1).toString() })),
    events,
    pending,
    flags: productFlags,
  }
}

export type Comparison = NonNullable<ReturnType<typeof compareProduct>>

// The list re-costs every product, so it is kept for each date until the data changes: a new import, or a
// submission decided. Only the numbers are cached, never anything per user.
const listCache = new Map<string, ReturnType<typeof computeList>>()

function dataVersion(): string {
  const v = get<{ i: number | null, d: string | null, n: number }>(
    `SELECT (SELECT MAX(id) FROM import_runs) AS i, (SELECT MAX(decided_at) FROM submissions) AS d,
            (SELECT COUNT(*) FROM submissions WHERE status = 'pending') AS n`)
  return `${v?.i}|${v?.d}|${v?.n}`
}

export function listProducts(date: string) {
  const key = `${dataVersion()}|${date}`
  let hit = listCache.get(key)
  if (!hit) {
    hit = computeList(date)
    if (listCache.size > 100) listCache.clear()
    listCache.set(key, hit)
  }
  return hit
}

function computeList(date: string) {
  const data = loadCostingData()
  const products = all<{ product_id: string }>('SELECT product_id FROM products ORDER BY product_id')
  return products.map((p) => {
    const c = compareProduct(p.product_id, date, data)!
    return {
      product_id: c.product_id, description: c.description,
      last_year: c.last_year.material_cost, today: c.today.material_cost, on_date: c.on_date.material_cost,
      change: c.change, change_pct: c.change_pct, changed_items: c.items.filter(i => i.direction !== 'same').length,
      pending: c.pending.length,
    }
  })
}

export function defaultDate(): string {
  return get<{ d: string }>('SELECT MAX(sap_costing_date) AS d FROM products')?.d ?? new Date().toISOString().slice(0, 10)
}
