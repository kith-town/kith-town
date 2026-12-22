/** What an answer's body says, or undefined when it is not JSON at all (a proxy's error page). */
export function readAnswer(text: string): unknown {
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** `/v1` says `{ error: { code, message } }`; the console's routes still say `{ error: "..." }`. */
export function errorMessage(parsed: unknown): string | undefined {
  if (!parsed || typeof parsed !== 'object' || !('error' in parsed)) return undefined
  const error = parsed.error
  if (typeof error === 'string') return error
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string')
    return error.message
  return undefined
}
