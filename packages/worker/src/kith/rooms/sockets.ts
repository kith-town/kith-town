/**
 * A room's sockets: one Durable Object per room, each socket tagged with the
 * member it belongs to and kept with WebSocket hibernation, so an idle room
 * costs nothing. The game's rules decide what each member sees; this is the
 * wiring both SRD sites had written twice.
 *
 * Only the site's Worker reaches a room. It checks who is asking and hands
 * the room the member in {@link MEMBER_HEADER}, which it always overwrites
 * ({@link toRoom}), so a browser can never name someone else. The room
 * trusts the header: forward every request to it through `toRoom`.
 */

/** The header the Worker sets to the member it signed in. */
export const MEMBER_HEADER = 'x-kithtown-member'

/**
 * A keep-alive the browser sends. Register the answer in the room's
 * constructor, `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG))`,
 * so the room answers {@link PONG} without waking.
 */
export const PING = 'ping'
export const PONG = 'pong'

/** Close codes a client acts on (4000 to 4999 are an application's own). */
export const CLOSE = {
  /** The room was closed by its owner: stop reconnecting. */
  roomClosed: 4001,
  /** This member was removed: stop reconnecting. */
  removed: 4002,
  /** The room no longer exists for this member. */
  gone: 4410
} as const

/** The slice of a socket the hub uses. */
export interface RoomSocket {
  readonly readyState: number
  send(message: string): void
  close(code?: number, reason?: string): void
  deserializeAttachment?(): unknown
}

/** The slice of `DurableObjectState` the hub uses. */
export interface RoomState<S extends RoomSocket = RoomSocket> {
  getWebSockets(tag?: string): S[]
  getTags(ws: S): string[]
  acceptWebSocket(ws: S, tags?: string[]): void
}

/** Send, never failing on a socket that is closing: its close handler does the rest. */
export function sendQuietly(ws: RoomSocket, text: string): void {
  try {
    ws.send(text)
  } catch {
    // Closing as we sent.
  }
}

/** Close, never failing on a socket that is already closing. */
export function closeQuietly(ws: RoomSocket, code: number, reason?: string): void {
  try {
    ws.close(code, reason)
  } catch {
    // Already closing.
  }
}

/** A request on its way to a room, carrying the member the Worker signed in and nothing a browser set. */
export function toRoom(request: Request, member: string): Request {
  const forwarded = new Request(request)
  // Encoded, as a header holds only Latin-1 and loses outer spaces; acceptSocket decodes it.
  forwarded.headers.set(MEMBER_HEADER, encodeURIComponent(member))
  return forwarded
}

const OPEN = 1

/** The member `toRoom` encoded, or undefined when there is none or it is not ours. */
function decodeMember(header: string | null): string | undefined {
  if (!header) return undefined
  try {
    return decodeURIComponent(header) || undefined
  } catch {
    return undefined
  }
}

/** The longest member id, in UTF-8 bytes, a socket can be tagged with. */
const MAX_MEMBER = 256

/** A room's open sockets, by member. */
export class RoomHub<S extends RoomSocket = RoomSocket> {
  constructor(private readonly ctx: RoomState<S>) {}

  /** The member a socket belongs to. */
  memberOf(ws: S): string | undefined {
    return this.ctx.getTags(ws)[0]
  }

  /** Open sockets, less one that is going. */
  open(gone?: S): S[] {
    return this.ctx.getWebSockets().filter(ws => ws !== gone && ws.readyState === OPEN)
  }

  /** The members with an open socket, watchers included (see `isHere` for who is at the table). */
  online(gone?: S): Set<string> {
    const members = new Set<string>()
    for (const ws of this.open(gone)) {
      const member = this.memberOf(ws)
      if (member !== undefined) members.add(member)
    }
    return members
  }

  /**
   * Each open socket hears its member's own view, built once per member. A
   * member whose view is `null` no longer belongs (an `undefined` view sends nothing): their sockets close with
   * `CLOSE.removed`. Every view is built (and stringified) before any is
   * sent, so a throw sends nothing.
   */
  snapshotEach(viewOf: (member: string) => unknown | null, gone?: S): void {
    const sockets = this.open(gone)
    // Every view is built before any is sent, so a throw leaves the whole table on the old state.
    const texts = new Map<string, string | null | undefined>()
    for (const ws of sockets) {
      const member = this.memberOf(ws)
      if (member === undefined || texts.has(member)) continue
      const view = viewOf(member)
      texts.set(member, view === null ? null : JSON.stringify(view))
    }
    for (const ws of sockets) {
      const member = this.memberOf(ws)
      const text = member === undefined ? undefined : texts.get(member)
      if (text === undefined) continue
      if (text === null) closeQuietly(ws, CLOSE.removed, 'Removed')
      else sendQuietly(ws, text)
    }
  }

  /** The same messages to every open socket whose member `hears` them. */
  sendEach(messages: readonly unknown[], hears: (member: string) => boolean = () => true): void {
    const texts = messages
      .map(message => JSON.stringify(message) as string | undefined)
      .filter(text => text !== undefined)
    for (const ws of this.open()) {
      const member = this.memberOf(ws)
      if (member === undefined || !hears(member)) continue
      for (const text of texts) sendQuietly(ws, text)
    }
  }

  /** Close every socket of `member`, or of everyone, with `code`. */
  close(code: number, reason: string, member?: string): void {
    for (const ws of this.ctx.getWebSockets(member)) closeQuietly(ws, code, reason)
  }

  /**
   * Close every socket, open or closing, whose member no longer `belongs` or
   * is unknown, with `CLOSE.gone`: the room is gone for them (a member the
   * table removed hears `CLOSE.removed` from `snapshotEach`).
   */
  closeGone(belongs: (member: string) => boolean): void {
    for (const ws of this.ctx.getWebSockets()) {
      const member = this.memberOf(ws)
      if (member === undefined || !belongs(member)) closeQuietly(ws, CLOSE.gone, 'Gone')
    }
  }
}

export interface AcceptOptions<S extends RoomSocket> {
  /** The subprotocol a socket must ask for; it is answered back. */
  protocol: string
  /** Whether this member may open a socket here now. */
  mayEnter(member: string): boolean
  /** A socket pair; in a Worker, `() => { const p = new WebSocketPair(); return [p[0], p[1]] }`. */
  pair(): [client: S, server: S]
}

/**
 * The room's answer to a socket the Worker let through: `426` without an
 * upgrade, `401` without a member (`toRoom` not used), `400` without the protocol or for a member id over 256
 * bytes, `403` for a member who may
 * not enter, else `101` with the server end accepted and tagged.
 */
export function acceptSocket<S extends RoomSocket>(
  ctx: RoomState<S>,
  request: Request,
  options: AcceptOptions<S>
): Response {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return new Response(null, { status: 426 })
  // No member: the Worker forwarded without `toRoom`.
  const member = decodeMember(request.headers.get(MEMBER_HEADER))
  if (member === undefined) return new Response(null, { status: 401 })
  const asked = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map(p => p.trim())
  if (!asked.includes(options.protocol)) return new Response(null, { status: 400 })
  // workerd refuses a tag over 256 bytes.
  if (new TextEncoder().encode(member).length > MAX_MEMBER)
    return new Response(null, { status: 400 })
  if (!options.mayEnter(member)) return new Response(null, { status: 403 })
  const [client, server] = options.pair()
  ctx.acceptWebSocket(server, [member])
  return new Response(null, {
    status: 101,
    headers: { 'sec-websocket-protocol': options.protocol },
    webSocket: client
  } as ResponseInit)
}

/**
 * A socket's message as JSON, or `null`: binary, too large, not JSON, or
 * without a string `type`. Validating the rest is the room's.
 */
export function readMessage(
  raw: string | ArrayBuffer,
  maxBytes: number = 128 * 1024
): { type: string } | null {
  if (typeof raw !== 'string' || raw.length > maxBytes) return null
  // A UTF-16 unit is at most 3 UTF-8 bytes: count them only when it could matter.
  if (raw.length * 3 > maxBytes && new TextEncoder().encode(raw).length > maxBytes) return null
  try {
    const value = JSON.parse(raw) as unknown
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    return typeof (value as { type?: unknown }).type === 'string'
      ? (value as { type: string })
      : null
  } catch {
    return null
  }
}
