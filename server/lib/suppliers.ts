// Match the many spellings of a supplier name ('Harmoni Industrial', 'Ho Chi') to one SAP vendor number.
// A name that matches no vendor, or more than one, is reported instead of guessed.
const SUFFIXES = new Set(['SDN', 'BHD', 'CO', 'LTD', 'GMBH', 'INC', 'JSC', 'BERHAD', 'PTE', 'LIMITED', 'CORP'])

export function simplify(name: string): string[] {
  return name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !SUFFIXES.has(w))
}

export type MatchHow = 'exact' | 'short name' | 'none' | 'ambiguous'

export class SupplierMatcher {
  private vendors: { id: string, name: string, words: string[] }[]

  constructor(vendors: { vendor_id: string, name: string }[]) {
    this.vendors = vendors.map(v => ({ id: v.vendor_id, name: v.name, words: simplify(v.name) }))
  }

  match(raw: string | null): { vendorId: string | null, name: string | null, how: MatchHow } {
    const words = raw ? simplify(raw) : []
    if (!words.length) return { vendorId: null, name: null, how: 'none' }
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((w, i) => w === b[i])
    const exact = this.vendors.filter(v => same(v.words, words))
    if (exact.length === 1) return { vendorId: exact[0]!.id, name: exact[0]!.name, how: 'exact' }
    const starts = this.vendors.filter(v => same(v.words.slice(0, words.length), words))
    if (starts.length === 1) return { vendorId: starts[0]!.id, name: starts[0]!.name, how: 'short name' }
    return { vendorId: null, name: null, how: starts.length > 1 ? 'ambiguous' : 'none' }
  }
}
