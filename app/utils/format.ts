// Display helpers. Values arrive from the server as exact decimal strings; these only format them for reading.
// money(v) shows at least 4 decimals (calculated costs); money(v, 2) is for prices as quoted. Extra non-zero
// digits are never cut, so 0.8162 stays 0.8162 with either.
export function money(v: string | number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || v === '') return '—'
  const [i, f = ''] = String(v).split('.')
  const frac = (f + '0'.repeat(digits)).slice(0, Math.max(digits, f.replace(/0+$/, '').length))
  return `${i!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ? `.${frac}` : ''}`
}

export function pct(v: string | number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`
}

export function day(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function dayTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export const STATUS_LABEL: Record<string, string> = { pending: 'Waiting for review', approved: 'Approved', rejected: 'Rejected', withdrawn: 'Withdrawn' }
