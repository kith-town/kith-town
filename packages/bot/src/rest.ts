// Discord's REST API for a bot's own calls: the few reads and edits a site's
// Worker makes with its token (who the token is, a server's channels, the edit
// that follows a deferred reply). `fetch` and nothing else, so it runs on
// workerd as it is and may be built anywhere, module scope included. A post
// into a channel is `postToChannel` (`./relay`), a command set `deployCommands`.

import { API, USER_AGENT } from './api'
import { DISCORD_POST_TIMEOUT_MS } from './relay'
import { jsonOf, sendRetrying } from './retry'

/**
 * Discord answered, and refused. `status` is its HTTP status and `code` its own
 * error code when it gave one (10003 for an unknown channel). The message ends
 * with Discord's own reason, a refused form's fields included, and names the
 * call without its path, which can carry an interaction's token.
 */
export class DiscordRestError extends Error {
  readonly status: number
  readonly code: number | null
  constructor(method: string, status: number, code: number | null, reason = '') {
    super(
      `Discord refused a ${method} (${status}${code === null ? '' : `, code ${code}`})${reason && `: ${reason}`}`
    )
    this.name = 'DiscordRestError'
    this.status = status
    this.code = code
  }
}

export interface DiscordRestOptions {
  /**
   * How many more times a call tries after a rate limit of up to ten seconds
   * (waited out), or at once after a server error, a dropped connection or a
   * timeout. A POST is sent again only after a rate limit: Discord may have
   * carried it out, and a second would post twice. 0, the default, reports what
   * Discord answered now: right where someone is waiting on the answer.
   */
  readonly retries?: number | undefined
  /** For tests, or a runtime with its own fetch. */
  readonly fetch?: typeof fetch | undefined
}

/**
 * Calls by path under the API's root (`/users/@me`), each answered with
 * Discord's JSON (undefined when it sends none). A refusal throws
 * `DiscordRestError`; anything else thrown means Discord was not reached, or
 * did not answer an attempt within `DISCORD_POST_TIMEOUT_MS`.
 */
export interface DiscordRest {
  get<T = unknown>(path: string, query?: Readonly<Record<string, string>>): Promise<T>
  post<T = unknown>(path: string, body: object): Promise<T>
  patch<T = unknown>(path: string, body: object): Promise<T>
}

/** What Discord says of a refusal: its code, and its reason in one line. */
function refusalOf(text: string): { code: number | null; reason: string } {
  // Null when it is not Discord's JSON (a gateway's page): the status says it all.
  const body = jsonOf(text) as { code?: unknown; message?: unknown; errors?: unknown } | null
  const said = typeof body?.message === 'string' ? body.message : ''
  const fields = body?.errors === undefined ? '' : JSON.stringify(body.errors)
  return {
    code: typeof body?.code === 'number' ? body.code : null,
    reason: [said, fields].filter(Boolean).join(' ').slice(0, 1000)
  }
}

/** A client that signs in as the bot `token` belongs to. */
export function discordRest(token: string, options: DiscordRestOptions = {}): DiscordRest {
  const call = async <T>(method: string, path: string, body?: object): Promise<T> => {
    const { ok, status, text } = await sendRetrying(
      signal =>
        // `fetch` is read at call time, so a test's stub of the global sees it.
        (options.fetch ?? fetch)(`${API}${path}`, {
          method,
          headers: {
            ...USER_AGENT,
            Authorization: `Bot ${token}`,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal
        }),
      {
        retries: options.retries ?? 0,
        repeatable: method !== 'POST',
        timeoutMs: DISCORD_POST_TIMEOUT_MS
      }
    )
    if (ok) return (text ? JSON.parse(text) : undefined) as T
    const { code, reason } = refusalOf(text)
    throw new DiscordRestError(method, status, code, reason)
  }
  return {
    get: (path, query) =>
      call('GET', query === undefined ? path : `${path}?${new URLSearchParams(query)}`),
    post: (path, body) => call('POST', path, body),
    patch: (path, body) => call('PATCH', path, body)
  }
}
