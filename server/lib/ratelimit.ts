// Small in-memory rate limiter (one process). Used for sign-in attempts and AI answers.
// For several server processes behind a load balancer, move this to a shared store (see docs/runbook.md).
const hits = new Map<string, number[]>()

/** Record one hit for key; return false when more than `max` hits fall inside the last `windowMs`. */
export function allow(key: string, max: number, windowMs: number): boolean {
  const t = Date.now()
  const recent = (hits.get(key) ?? []).filter(x => t - x < windowMs)
  recent.push(t)
  hits.set(key, recent)
  if (hits.size > 50_000) {                       // keep memory bounded
    for (const [k, v] of hits) if (!v.some(x => t - x < windowMs)) hits.delete(k)
  }
  return recent.length <= max
}

export function resetLimits(): void {
  hits.clear()
}
