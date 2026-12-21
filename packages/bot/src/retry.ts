// One call to Discord, tried again while that is safe. Shared by `./rest` and
// `./deploy-commands`; not an entry of its own.

/** The longest rate limit a call waits out before it tries again. */
const RETRY_LIMIT_SECONDS = 10

/** A response with its body read, so an answer cut short counts as a failed attempt. */
export interface Answer {
  readonly ok: boolean
  readonly status: number
  readonly text: string
}

export interface RetryOptions {
  /** How many more times to send. */
  readonly retries: number
  /** Whether a second send is harmless when the first may have been carried out. */
  readonly repeatable: boolean
  /** How long one attempt may take, its body included. */
  readonly timeoutMs: number
}

/** The body as JSON, or null when it is not. */
export function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Discord says how long in the body (to the millisecond) and in a header. */
function retryAfter(text: string, header: string | null): number {
  const body = jsonOf(text) as { retry_after?: unknown } | null
  const seconds = Number(body?.retry_after ?? header ?? 1)
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : 1
}

/**
 * Sends, then up to `retries` times more: after a rate limit of up to ten
 * seconds (waited out), and, when the call is `repeatable`, at once after a
 * server error, a dropped connection or a timeout, where Discord may or may not
 * have carried it out. Gives the last answer, or throws the last failure.
 */
export async function sendRetrying(
  send: (signal: AbortSignal) => Promise<Response>,
  { retries, repeatable, timeoutMs }: RetryOptions
): Promise<Answer> {
  for (let left = retries; ; left -= 1) {
    let response: Response
    let text: string
    try {
      response = await send(AbortSignal.timeout(timeoutMs))
      text = await response.text()
    } catch (error) {
      if (left > 0 && repeatable) continue
      throw error
    }
    const { ok, status, headers } = response
    if (left <= 0) return { ok, status, text }
    if (status === 429) {
      const seconds = retryAfter(text, headers.get('Retry-After'))
      if (seconds > RETRY_LIMIT_SECONDS) return { ok, status, text }
      await new Promise(resolve => setTimeout(resolve, seconds * 1000))
    } else if (status < 500 || !repeatable) return { ok, status, text }
  }
}
