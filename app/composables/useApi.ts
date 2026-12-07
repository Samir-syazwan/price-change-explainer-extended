// Calls the server and turns its errors into plain text plus per-field messages for the forms.
export interface ApiProblem { message: string, fields: Record<string, string>, status: number }

export function problemOf(e: unknown): ApiProblem {
  const err = e as { statusCode?: number, statusMessage?: string, data?: { statusMessage?: string, message?: string, data?: { fields?: Record<string, string> } } }
  const status = err?.statusCode ?? 0
  const message = err?.data?.statusMessage || err?.data?.message || err?.statusMessage
    || (status ? `Something went wrong (error ${status}).` : 'The server could not be reached. Check that it is running.')
  return { message, fields: err?.data?.data?.fields ?? {}, status }
}

export function api<T>(url: string, opts: Parameters<typeof $fetch>[1] = {}): Promise<T> {
  const headers = import.meta.server ? useRequestHeaders(['cookie']) : undefined
  return $fetch<T>(url, { ...opts, headers: { ...headers, ...(opts.headers as Record<string, string> ?? {}) } }) as Promise<T>
}
