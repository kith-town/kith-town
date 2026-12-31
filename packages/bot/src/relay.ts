// The relay: a site's Worker asking its own bot to post into a Discord channel
// bound to a table. The site holds the table and knows when something happened
// (the stop sign pressed, the GM's alert, what players did); the bot holds the
// token and the game's own card design. So the site sends what happened over a
// service binding, and the bot renders it and posts it as a new message.
//
// One module, both ends: the wire (paths, requests, the answer), the bot's
// handler (`createRelay`) and the site's client (`relayClient`). It loads no
// Discord library, so a site's web Worker can import it whole.
//
// Each bot keeps its own design: `createRelay` takes the message for each post
// from the bot. The kit fixes what every table reads the same: the words a
// failure is told in, the caps on an alert and an events burst, and that a post
// pings nobody (`allowed_mentions` is empty).

import { API, USER_AGENT } from './api'

/** How long a site waits for its bot before it reports the post failed (it may still post). */
const RELAY_TIMEOUT_MS = 10_000

/** The stop sign: the bot's fixed words, so nothing a player typed reaches Discord this way. */
export const RELAY_POST_STOP_PATH = '/relay/post-stop'
/** The GM's alert to the table: their words, under the bot's heading. */
export const RELAY_POST_ALERT_PATH = '/relay/post-alert'
/** What players did at the table, one line each, a burst as one message. */
export const RELAY_POST_EVENTS_PATH = '/relay/post-events'

/**
 * The longest alert a post carries; longer is cut, with an ellipsis. Below
 * Discord's 2,000-character `content`, so a design's heading fits beside it.
 * @internal
 */
export const ALERT_POST_MAX = 1800
/** The most lines one events post carries; a longer burst says how many more. */
export const EVENTS_POST_MAX_LINES = 12
/**
 * The longest line an events post carries; longer is cut, with an ellipsis.
 * @internal
 */
export const EVENT_LINE_MAX = 200
/**
 * The most characters an events post's lines come to, newlines included;
 * lines past it are counted in "and N more". Below Discord's 2,000-character
 * `content`, so a design's own marks (`-# ` before each line) fit too.
 * @internal
 */
export const EVENTS_POST_MAX_CHARS = 1500
/**
 * How long the bot waits on Discord: less than `RELAY_TIMEOUT_MS`, so the bot answers first.
 * @internal
 */
export const DISCORD_POST_TIMEOUT_MS = 8000

/** A relay path as a service binding's `fetch` takes it: a whole URL, of which only the path is read. */
export function relayUrl(path: string): string {
  return `https://relay${path}`
}

/** The site's service binding to its bot (`services` in its wrangler config, the bot's relay entrypoint). */
export interface RelayBinding {
  fetch(input: string, init?: RequestInit): Promise<Response>
}

/** Where the stop sign posts, and the game's name for its words (`stopSignWords`), if the bot names it. */
export interface PostStopRequest {
  readonly channelId: string
  readonly game?: string
}

/** The alert's channel and words. */
export interface PostAlertRequest {
  readonly channelId: string
  readonly message: string
}

/** The events' channel and their lines, oldest first, and the game's name, where its channel has more than one. */
export interface PostEventsRequest {
  readonly channelId: string
  readonly game?: string
  readonly lines: readonly string[]
}

/**
 * Every post's answer. A failure carries Discord's HTTP status when Discord
 * answered (null when the post could not be built, or Discord or the bot could
 * not be reached) and a sentence fit to show whoever posted.
 */
export type RelayPostResult =
  | { readonly ok: true; readonly messageId: string }
  | { readonly ok: false; readonly status: number | null; readonly message: string }

/** A Discord channel id: a snowflake, digits only. */
export function isChannelId(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,25}$/.test(value)
}

/**
 * The alert as it posts: trimmed, and cut to `ALERT_POST_MAX` with an ellipsis.
 * @internal
 */
export function alertText(message: string): string {
  const text = message.trim()
  return text.length > ALERT_POST_MAX ? `${text.slice(0, ALERT_POST_MAX - 1)}…` : text
}

/**
 * The events as they post: each line flattened to one line with its Markdown
 * escaped and cut to `EVENT_LINE_MAX`, empty ones dropped, at most
 * `EVENTS_POST_MAX_LINES` coming to at most `EVENTS_POST_MAX_CHARS`, then
 * "and N more" when the burst was longer.
 */
export function eventLines(lines: readonly string[]): string[] {
  const kept = lines
    .map(line => {
      const flat = line
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/([\\*_~`|>#])/g, '\\$1')
      return flat.length > EVENT_LINE_MAX ? `${flat.slice(0, EVENT_LINE_MAX - 1)}…` : flat
    })
    .filter(line => line.length > 0)
  const shown: string[] = []
  const fits = (line: string): boolean =>
    shown.length < EVENTS_POST_MAX_LINES &&
    shown.reduce((sum, kept) => sum + kept.length + 1, 0) + line.length <= EVENTS_POST_MAX_CHARS
  for (const line of kept) {
    if (!fits(line)) break
    shown.push(line)
  }
  const more = kept.length - shown.length
  return more > 0 ? [...shown, `and ${more} more`] : shown
}

// ---- The bot's end ------------------------------------------------------------

/** A message as the bot's design builds it: Discord's JSON, before the relay adds `allowed_mentions`. */
export interface RelayMessage {
  readonly content?: string
  readonly components?: readonly unknown[]
  readonly embeds?: readonly unknown[]
  readonly flags?: number
}

/** Discord's refusal, worded for whoever posted. */
function discordFailure(status: number, code: number | null = null): string {
  if (status === 404 || code === 10003) return 'The bound channel no longer exists.'
  if (status === 403 || code === 50001 || code === 50013)
    return 'The bot cannot post in the bound channel: add it to the server and let it send messages there.'
  if (status === 429) return 'Discord is rate-limiting the bot; try again in a moment.'
  return `Discord refused the post (${status}).`
}

export interface PostToChannelOptions {
  /** For tests, or a runtime with its own fetch. */
  readonly fetch?: typeof fetch | undefined
  /** Told of a failure that is not Discord's answer (Discord unreachable), for the bot's error log. */
  readonly onError?: ((error: unknown) => void) | undefined
}

/**
 * Posts one message to a channel with the bot token and answers with its id,
 * or Discord's refusal in words. One attempt, never waiting out a rate limit:
 * whoever posted is waiting, and a retry is theirs. Pings nobody.
 * @internal
 */
export async function postToChannel(
  token: string,
  channelId: string,
  message: RelayMessage,
  options: PostToChannelOptions = {}
): Promise<RelayPostResult> {
  if (!isChannelId(channelId))
    return { ok: false, status: null, message: 'That channel cannot be posted to.' }
  const send = options.fetch ?? fetch
  try {
    const response = await send(`${API}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: {
        ...USER_AGENT,
        'Content-Type': 'application/json',
        Authorization: `Bot ${token}`
      },
      body: JSON.stringify({ ...message, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(DISCORD_POST_TIMEOUT_MS)
    })
    const body = (await response.json().catch(() => null)) as {
      id?: unknown
      code?: unknown
    } | null
    if (response.ok) return { ok: true, messageId: typeof body?.id === 'string' ? body.id : '' }
    const code = typeof body?.code === 'number' ? body.code : null
    return { ok: false, status: response.status, message: discordFailure(response.status, code) }
  } catch (error) {
    options.onError?.(error)
    return { ok: false, status: null, message: 'Discord could not be reached.' }
  }
}

/** Where a staging copy's posts go, and who they say they are from. */
export interface WebhookPost {
  /**
   * The channel's webhook: `https://discord.com/api/webhooks/<id>/<token>`. It
   * posts to that one channel and can do nothing else, so a Worker that holds
   * it and no bot token cannot reach another channel or a person.
   */
  readonly url: string
  /** The name on the post: which site it is from, and where it would have gone. */
  readonly name?: string | undefined
}

/** Whether a component works only on an app's own message (a button with a `custom_id`, a menu). */
function isInteractive(component: unknown): boolean {
  const { type, style } = component as { type?: number; style?: number }
  // 2 is a button, whose link style (5) needs no app; 3 and 5 to 8 are menus.
  return (type === 2 && style !== 5) || type === 3 || (type !== undefined && type >= 5 && type <= 8)
}

/** Components as a webhook may post them: rows and accessories only an app can answer are left out. */
function withoutInteractive(components: readonly unknown[]): unknown[] {
  return components.flatMap(component => {
    const {
      type,
      components: inner,
      accessory
    } = component as {
      type?: number
      components?: readonly unknown[]
      accessory?: unknown
    }
    if (isInteractive(component)) return []
    const kept = inner && withoutInteractive(inner)
    // An action row (1) or a container (17) left empty is refused.
    if (kept?.length === 0) return []
    // A section (9) must have its accessory: without one, its texts stand alone.
    if (type === 9 && accessory && isInteractive(accessory)) return kept ?? []
    return [kept ? { ...(component as object), components: kept } : component]
  })
}

/**
 * Posts one message through a webhook, answering as `postToChannel` does. For a
 * staging copy, whose every post lands in one channel whatever channel it names.
 * Buttons and menus are left out: Discord takes them only from an app. Pings nobody.
 */
export async function postToWebhook(
  webhook: WebhookPost,
  message: RelayMessage,
  options: PostToChannelOptions = {}
): Promise<RelayPostResult> {
  const { content, embeds, flags } = message
  const components = message.components && withoutInteractive(message.components)
  const send = options.fetch ?? fetch
  try {
    const response = await send(`${webhook.url}?wait=true&with_components=true`, {
      method: 'POST',
      headers: { ...USER_AGENT, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(content === undefined ? {} : { content }),
        ...(embeds === undefined ? {} : { embeds }),
        ...(components?.length ? { components } : {}),
        ...(flags === undefined ? {} : { flags }),
        ...(webhook.name === undefined ? {} : { username: webhook.name.slice(0, 80) }),
        allowed_mentions: { parse: [] }
      }),
      signal: AbortSignal.timeout(DISCORD_POST_TIMEOUT_MS)
    })
    const body = (await response.json().catch(() => null)) as { id?: unknown } | null
    if (response.ok) return { ok: true, messageId: typeof body?.id === 'string' ? body.id : '' }
    return { ok: false, status: response.status, message: discordFailure(response.status) }
  } catch (error) {
    options.onError?.(error)
    return { ok: false, status: null, message: 'Discord could not be reached.' }
  }
}

/** The bot's own design for each post. A post a bot leaves out answers 404, as an unknown path. */
export interface RelayDesign {
  readonly stop?: ((request: PostStopRequest) => RelayMessage) | undefined
  /** Given the request with its `message` already through `alertText`. */
  readonly alert?: ((request: PostAlertRequest) => RelayMessage) | undefined
  /** Given the request with its `lines` already through `eventLines`. */
  readonly events?: ((request: PostEventsRequest) => RelayMessage) | undefined
}

/** A post the game adds (its roll card), given the parsed body and a way to post. */
export type RelayRoute = (
  body: unknown,
  post: (channelId: string, message: RelayMessage) => Promise<RelayPostResult>
) => Promise<Response>

export interface RelayOptions extends PostToChannelOptions {
  /** The bot token. Unset, every post answers that posting is not set up. */
  readonly token: string | undefined
  /** On a staging copy: every post goes here, whichever channel it names, and `token` is never used. */
  readonly webhook?: WebhookPost | undefined
  readonly design: RelayDesign
  /** The game's own paths (a roll, a channel look-up), by path, answered as they answer. */
  readonly routes?: Readonly<Record<string, RelayRoute>> | undefined
}

/** A relay answer, as the site's client reads it. */
export function relayAnswer(result: RelayPostResult, status = 200): Response {
  return Response.json(result, { status })
}

function refused(message: string, status: number): Response {
  return relayAnswer({ ok: false, status: null, message }, status)
}

/**
 * The bot's relay: a `fetch` handler for its relay entrypoint. Only POSTs to
 * the relay paths; every failure answers in words (`RelayPostResult`), since
 * the site shows or logs them and a post must never fail silently.
 *
 * ```ts
 * export class Relay extends WorkerEntrypoint<Env> {
 *   override fetch(request: Request) {
 *     return createRelay({ token: this.env.DISCORD_TOKEN, design })(request)
 *   }
 * }
 * ```
 *
 * Reached only over the site's service binding, never from the internet, so
 * it asks no secret of its caller.
 */
export function createRelay(options: RelayOptions): (request: Request) => Promise<Response> {
  const post = (channelId: string, message: RelayMessage): Promise<RelayPostResult> =>
    options.webhook
      ? postToWebhook(options.webhook, message, options)
      : options.token
        ? postToChannel(options.token, channelId, message, options)
        : Promise.resolve({ ok: false, status: null, message: 'Posting to Discord is not set up.' })
  const { design } = options

  const handle = async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url)
    const route = options.routes?.[pathname]
    const known =
      route !== undefined ||
      (pathname === RELAY_POST_STOP_PATH && design.stop !== undefined) ||
      (pathname === RELAY_POST_ALERT_PATH && design.alert !== undefined) ||
      (pathname === RELAY_POST_EVENTS_PATH && design.events !== undefined)
    if (request.method !== 'POST' || !known)
      return Response.json({ error: 'not found' }, { status: 404 })

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (route !== undefined) return route(body, post)
    const fields = body !== null && typeof body === 'object' ? body : {}
    const { channelId } = fields
    if (!isChannelId(channelId)) return refused('That channel cannot be posted to.', 400)

    const game = typeof fields.game === 'string' && fields.game.trim() ? fields.game : undefined

    if (pathname === RELAY_POST_STOP_PATH && design.stop) {
      return relayAnswer(
        await post(channelId, design.stop(game ? { channelId, game } : { channelId }))
      )
    }
    if (pathname === RELAY_POST_ALERT_PATH && design.alert) {
      const message = typeof fields.message === 'string' ? alertText(fields.message) : ''
      if (!message) return refused('That alert cannot be posted.', 400)
      return relayAnswer(await post(channelId, design.alert({ channelId, message })))
    }
    if (pathname === RELAY_POST_EVENTS_PATH && design.events) {
      const raw = fields.lines
      const lines =
        Array.isArray(raw) && raw.every(line => typeof line === 'string') ? eventLines(raw) : []
      if (lines.length === 0) return refused('Those events cannot be posted.', 400)
      return relayAnswer(
        await post(
          channelId,
          design.events(game ? { channelId, game, lines } : { channelId, lines })
        )
      )
    }
    return Response.json({ error: 'not found' }, { status: 404 })
  }

  return async request => {
    try {
      return await handle(request)
    } catch (error) {
      // A design or a game route threw: still an answer in words, and the bot's log hears of it.
      options.onError?.(error)
      return refused('The bot could not build that post.', 500)
    }
  }
}

// ---- The site's end -----------------------------------------------------------

export interface RelayClientOptions {
  /** How long to wait for the bot; `RELAY_TIMEOUT_MS` by default. */
  readonly timeoutMs?: number | undefined
}

/** The site's posts through its bot. Each answers `RelayPostResult`; none throws. */
export interface RelayClient {
  /** Any relay path, a game's own included, with its JSON body. */
  post(path: string, body: object): Promise<RelayPostResult>
  stop(request: PostStopRequest): Promise<RelayPostResult>
  alert(request: PostAlertRequest): Promise<RelayPostResult>
  events(request: PostEventsRequest): Promise<RelayPostResult>
}

/**
 * The site's client for its bot's relay, over the service binding. With no
 * binding (a preview, a local run) every post answers that posting is not set up.
 */
export function relayClient(
  binding: RelayBinding | undefined,
  options: RelayClientOptions = {}
): RelayClient {
  const timeout = options.timeoutMs ?? RELAY_TIMEOUT_MS
  const post = async (path: string, body: object): Promise<RelayPostResult> => {
    if (binding === undefined)
      return { ok: false, status: null, message: 'Posting to Discord is not set up.' }
    try {
      const response = await binding.fetch(relayUrl(path), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout)
      })
      const answer = (await response.json().catch(() => null)) as Partial<RelayPostResult> | null
      if (answer?.ok === true)
        return { ok: true, messageId: typeof answer.messageId === 'string' ? answer.messageId : '' }
      if (answer?.ok === false && typeof answer.message === 'string')
        return {
          ok: false,
          status: typeof answer.status === 'number' ? answer.status : null,
          message: answer.message
        }
      return { ok: false, status: null, message: 'The bot did not answer.' }
    } catch {
      // A timeout lands here too, and the bot may yet post: say so, so nobody presses twice.
      return {
        ok: false,
        status: null,
        message: 'The bot could not be reached; the post may still arrive.'
      }
    }
  }
  return {
    post,
    stop: request => post(RELAY_POST_STOP_PATH, request),
    alert: request => post(RELAY_POST_ALERT_PATH, request),
    events: request => post(RELAY_POST_EVENTS_PATH, request)
  }
}
