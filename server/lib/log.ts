// Structured logs (PR-2): one JSON object per line on the console, with the request ID.
// Never log passwords, keys, cookies, request bodies or supplier contact details.
type Level = 'info' | 'warn' | 'error'

export function log(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields })
  if (level === 'error') console.error(line)
  else console.log(line)
}
