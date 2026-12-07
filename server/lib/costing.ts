// Re-costing a product, the way SAP costs a BOM (worked out from CS03 and the exported files, checked on import):
//   unit cost of an item = simple average over the item's SAP suppliers on the costing date of
//                          price / per x the SAP exchange rate valid on that date (MYR per unit of currency)
//   line value           = qty x unit cost, rounded to 4 decimals; product material cost = sum of line values.
// SAP decides WHICH suppliers count (a price condition valid on the date). The exact price comes from the item
// manager's price list (SAP's export shows 2 decimals only); where they truly disagree SAP's price is used and
// flagged. An approved submission replaces a supplier's price from its effective date.
// All money arithmetic is exact (decimal.js), never floating point.
import Decimal from 'decimal.js'

export const ROUNDING = new Decimal('0.005')        // SAP's export shows 2 decimals

export interface SapPriceRow { item_id: string, vendor_id: string, price: string, currency: string, per: number, valid_from: string, valid_to: string, source: string }
export interface LegacyPriceRow { id: number, item_id: string, vendor_id: string, price: string, currency: string, per: number, effective_date: string, reason: string | null, source: string }
export interface FxRow { currency: string, valid_from: string, rate: string, source: string }
export interface SubmissionRow { id: number, vendor_id: string, item_id: string, price: string, currency: string, per: number, effective_date: string, reason: string, submitted_at: string, decided_at: string | null, vendor_name?: string }

export interface CostingData {
  sapPrices: SapPriceRow[]
  legacyPrices: LegacyPriceRow[]
  fx: FxRow[]
  approved: SubmissionRow[]
}

export type PriceSource =
  | { type: 'price_list', ref: string, legacy_id: number, reason: string | null }
  | { type: 'sap', ref: string }
  | { type: 'submission', submission_id: number, submitted_at: string, reason: string }

export interface SupplierPrice {
  vendor_id: string
  price: string
  per: number
  currency: string
  effective_date: string
  rate: string | null
  myr_per_unit: string | null
  source: PriceSource
  flags: string[]
}

export interface ItemCost {
  item_id: string
  unit_cost: string | null          // 5 decimals, as SAP shows it
  suppliers: SupplierPrice[]
  flags: string[]
}

export function rateOn(fx: FxRow[], currency: string, date: string): FxRow | null {
  if (currency === 'MYR') return { currency, valid_from: '0000-01-01', rate: '1', source: 'MYR' }
  let best: FxRow | null = null
  for (const r of fx) {
    if (r.currency === currency && r.valid_from <= date && (!best || r.valid_from > best.valid_from)) best = r
  }
  return best
}

function sapInForce(data: CostingData, item: string, vendor: string, date: string): SapPriceRow | null {
  return data.sapPrices.find(p => p.item_id === item && p.vendor_id === vendor && p.valid_from <= date && date <= p.valid_to) ?? null
}

/** The suppliers SAP uses for an item on a date. */
export function sapSuppliers(data: CostingData, item: string, date: string): string[] {
  return [...new Set(data.sapPrices.filter(p => p.item_id === item && p.valid_from <= date && date <= p.valid_to).map(p => p.vendor_id))].sort()
}

/** A supplier's price for an item on a date: legacy price (price list checked against SAP), or a newer approved submission. */
export function supplierPrice(data: CostingData, item: string, vendor: string, date: string, useSubmissions: boolean): Omit<SupplierPrice, 'rate' | 'myr_per_unit'> | null {
  const sap = sapInForce(data, item, vendor, date)
  if (!sap) return null
  const history = data.legacyPrices.filter(p => p.item_id === item && p.vendor_id === vendor && p.effective_date <= date)
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date) || a.id - b.id)
  const latest = history.at(-1)
  const flags: string[] = []
  let base: Omit<SupplierPrice, 'rate' | 'myr_per_unit'>
  if (latest && new Decimal(latest.price).minus(sap.price).abs().lte(ROUNDING) && latest.per === sap.per) {
    base = { vendor_id: vendor, price: latest.price, per: latest.per, currency: latest.currency, effective_date: latest.effective_date,
      source: { type: 'price_list', ref: latest.source, legacy_id: latest.id, reason: latest.reason }, flags }
  }
  else {
    if (latest) {
      flags.push(`price list shows ${latest.currency} ${latest.price}/${latest.per} from ${latest.effective_date} (${latest.source}) `
        + `but SAP uses ${sap.currency} ${sap.price}/${sap.per}; SAP's price is used`)
    }
    else flags.push('no price list entry for this supplier: SAP\'s 2-decimal price is used')
    base = { vendor_id: vendor, price: sap.price, per: sap.per, currency: sap.currency, effective_date: sap.valid_from,
      source: { type: 'sap', ref: sap.source }, flags }
  }
  if (!useSubmissions) return base
  const sub = data.approved.filter(s => s.item_id === item && s.vendor_id === vendor && s.effective_date <= date)
    .sort((a, b) => a.effective_date.localeCompare(b.effective_date) || a.id - b.id).at(-1)
  if (sub && sub.effective_date >= base.effective_date) {
    return { vendor_id: vendor, price: sub.price, per: sub.per, currency: sub.currency, effective_date: sub.effective_date,
      source: { type: 'submission', submission_id: sub.id, submitted_at: sub.submitted_at, reason: sub.reason }, flags: [] }
  }
  return base
}

export function itemCost(data: CostingData, item: string, date: string, useSubmissions: boolean): ItemCost {
  const suppliers: SupplierPrice[] = []
  const flags: string[] = []
  for (const v of sapSuppliers(data, item, date)) {
    const p = supplierPrice(data, item, v, date, useSubmissions)
    if (!p) continue
    const rate = rateOn(data.fx, p.currency, date)
    if (!rate) flags.push(`no exchange rate for ${p.currency} on ${date}: supplier ${v} left out`)
    const myr = rate ? new Decimal(p.price).div(p.per).mul(rate.rate) : null
    suppliers.push({ ...p, rate: rate?.rate ?? null, myr_per_unit: myr?.toString() ?? null })
  }
  const counted = suppliers.filter(s => s.myr_per_unit !== null)
  if (!counted.length) flags.push('no SAP supplier with a price on this date')
  const unit = counted.length
    ? counted.reduce((a, s) => a.plus(s.myr_per_unit!), new Decimal(0)).div(counted.length).toDecimalPlaces(5)
    : null
  return { item_id: item, unit_cost: unit?.toFixed(5) ?? null, suppliers, flags }
}

export interface BomLine { item_no: string, item_id: string, qty: string }

export function productCost(data: CostingData, lines: BomLine[], date: string, useSubmissions: boolean) {
  let total = new Decimal(0)
  const out = lines.map((l) => {
    const c = itemCost(data, l.item_id, date, useSubmissions)
    const value = c.unit_cost === null ? null : new Decimal(l.qty).mul(c.unit_cost).toDecimalPlaces(4)
    if (value) total = total.plus(value)
    return { ...l, ...c, value: value?.toFixed(4) ?? null }
  })
  return { lines: out, material_cost: total.toFixed(4) }
}
