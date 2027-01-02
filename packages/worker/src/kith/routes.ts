// What a game site's campaign pages ask its Worker, answered over HTTP (see ./index.ts). Who may
// do what, and the words for why not, are `kithCampaigns`'s; a site says what a campaign looks like.
import type { Waiting, WaitingEdit } from '@kithtown/core/kith'
import { errorJson, json, sameOrigin } from '../http'
import type { KithCampaigns } from './connect'
import { CampaignRefusal } from './refusal'
import type { KithCaller } from './site'

export interface CampaignRoutes {
  readonly campaigns: KithCampaigns
  /** The path they are under: `/api/campaigns`. */
  readonly path: string
  /** Whoever asks, or null for nobody signed in. */
  readonly me: KithCaller | null
  /** Campaign `id` as somebody in it sees it, as JSON. Null when it is gone. */
  show(id: string, me: KithCaller): Promise<object | null>
  /** The ones they run and play in, as JSON. Without it, `GET ` is the site's to answer. */
  list?(me: KithCaller): Promise<object>
  /** Their characters a GM edited lately, newest edit of each, for the count in the header. */
  edits?(me: KithCaller): Promise<readonly WaitingEdit[]>
}

/** The longest thing a page sends: a name, an id, or a line with every character escaped. */
const BODY_BYTES = 32 * 1024
const CODE = /^[A-Za-z0-9_-]{1,100}$/

/** The object a page sent; empty for anything else. */
async function sent(request: Request): Promise<Readonly<Record<string, unknown>>> {
  if (Number(request.headers.get('content-length') ?? 0) > BODY_BYTES) return {}
  const text = await request.text()
  if (text.length > BODY_BYTES) return {}
  try {
    const body: unknown = JSON.parse(text)
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const decoded = (part: string): string => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/**
 * The answer to a request under `path`, or null for one that is the site's own:
 *
 * - `GET ` the ones they are in.
 * - `GET waiting/` what waits on them on Kith, and which characters their GM edited (`<st-waiting>`).
 * - `GET start/` whether they may start one, and what it could be linked to. `POST {link: true}`
 *   links their account; `POST {id?, name?, kithCampaignId?}` starts one.
 * - `GET join/<invite>/` what an invite is for, signed in or not. `POST join/ {invite}` joins it.
 * - `GET <id>/` one campaign. `DELETE` deletes it for its GM, and leaves it for a player.
 * - `PUT <id>/name/ {name}`, `PUT <id>/gm/ {accountId}`, `POST <id>/invite/` and
 *   `DELETE <id>/seats/<account>/`: its GM renames it, hands it over, makes a new invite, takes
 *   somebody off.
 * - `GET <id>/kith/` its Kith side. `PUT <id>/kith/answer/ {sessionId, intent}` answers its next
 *   session, `GET` and `POST <id>/kith/safety/` are its safety tools, and `POST <id>/kith/wiki/`
 *   its wiki. `POST <id>/kith/link/`: its GM links one that isn't on Kith. `GET <id>/kith/hearing/`
 *   and `PUT {by, timezone?}` are how the reader hears about sessions. `GET <id>/kith/out/`: for
 *   its GM, who is out of the session being played now.
 * - `GET` and `POST <id>/stop/` see and press its stop sign, and `DELETE <id>/stop/?at=` takes it
 *   down, on a site that keeps it in `stopsInD1`.
 *
 * A refusal is `{ errorMessage }`, for the reader. Every change must come from the site's own page.
 */
export async function answerCampaigns(
  request: Request,
  routes: CampaignRoutes
): Promise<Response | null> {
  const url = new URL(request.url)
  const base = routes.path.replace(/\/$/, '')
  if (url.pathname !== base && !url.pathname.startsWith(`${base}/`)) return null
  const parts = url.pathname
    .slice(base.length + 1)
    .split('/')
    .filter(part => part !== '')
    .map(decoded)
  try {
    return await answered(request, url, parts, routes)
  } catch (error) {
    if (error instanceof CampaignRefusal) return errorJson(error.status, error.message)
    throw error
  }
}

const done = (): Response =>
  new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })

async function answered(
  request: Request,
  url: URL,
  [first, second, third, ...rest]: readonly string[],
  routes: CampaignRoutes
): Promise<Response | null> {
  const { campaigns, me } = routes
  const ask = [request.method, ...(first === undefined ? [] : [first]), second ?? ''].join(' ')
  const invites = first === 'join' && second !== undefined && third === undefined
  // A link is opened before anybody signs in.
  if (invites && request.method === 'GET') {
    if (!CODE.test(second)) throw new CampaignRefusal('badInvite')
    if (me !== null) await campaigns.comeIn(me.accountId)
    return json(await campaigns.invited(second, me))
  }
  if (request.method !== 'GET' && !sameOrigin(request, url)) return errorJson(403, 'Forbidden')
  if (me === null) return errorJson(401, 'Sign in first')

  const show = async (id: string): Promise<Response> => {
    const shown = await routes.show(id, me)
    if (shown === null) throw new CampaignRefusal('missing')
    return json(shown)
  }

  if (first === undefined) {
    if (request.method !== 'GET' || routes.list === undefined) return null
    // Joined on Kith before they had an account here: they are in it from now. Asked at once, as
    // hardly anybody has.
    const [cameIn, listed] = await Promise.all([campaigns.comeIn(me.accountId), routes.list(me)])
    return json(cameIn ? await routes.list(me) : listed)
  }
  if (ask === 'GET waiting ') {
    const [items, edits] = await Promise.all([
      campaigns.inbox(me),
      // One of the two can't be read: the other still counts.
      routes.edits?.(me).catch((error: unknown) => {
        console.error('[kith] no GM edits to count', error)
        return []
      })
    ])
    return json({ account: me.accountId, items, edits: edits ?? [] } satisfies Waiting)
  }
  if (ask === 'GET start ') return json(await campaigns.look(me))
  if (ask === 'POST start ') {
    const { link, id, name, kithCampaignId: picked } = await sent(request)
    if (link === true) return json(await campaigns.look(me, { link: true }))
    if (id === 'start' || id === 'join' || id === 'waiting') return errorJson(400, 'Not a campaign')
    for (const one of [id, picked])
      if (one !== undefined && (typeof one !== 'string' || !CODE.test(one)))
        return errorJson(400, 'Not a campaign')
    return show(
      await campaigns.start(me, {
        id: id as string | undefined,
        picked: picked as string | undefined,
        name: typeof name === 'string' ? name : undefined
      })
    )
  }
  if (ask === 'POST join ') {
    const { invite } = await sent(request)
    if (typeof invite !== 'string' || !CODE.test(invite)) throw new CampaignRefusal('badInvite')
    return show((await campaigns.join(me, invite)).id)
  }
  if (first === 'start' || first === 'join' || first === 'waiting' || rest.length > 0) return null
  return one(request, url, { id: first, sub: [second, third], me, show }, campaigns)
}

async function one(
  request: Request,
  url: URL,
  {
    id,
    sub: [what, which],
    me,
    show
  }: {
    id: string
    sub: readonly [string | undefined, string | undefined]
    me: KithCaller
    show: (id: string) => Promise<Response>
  },
  campaigns: KithCampaigns
): Promise<Response | null> {
  const { method } = request
  const role = await campaigns.role(me, id)
  if (method === 'DELETE' && what === undefined) {
    // A page open since before it was hidden may still delete it.
    if (role === 'player') await campaigns.leave(me, id)
    else await campaigns.end(me, id)
    return done()
  }
  if (role === null) throw new CampaignRefusal('missing')
  switch ([method, what, which === undefined ? '' : what === 'seats' ? '*' : which].join(' ')) {
    case 'GET  ':
      return show(id)
    case 'PUT name ': {
      const { name } = await sent(request)
      await campaigns.rename(me, id, typeof name === 'string' ? name : '')
      return show(id)
    }
    case 'PUT gm ': {
      const { accountId } = await sent(request)
      if (typeof accountId !== 'string') return errorJson(400, 'Pick a player')
      await campaigns.handOver(me, id, accountId)
      return show(id)
    }
    case 'POST invite ':
      await campaigns.newInvite(me, id)
      return show(id)
    case 'DELETE seats *':
      await campaigns.remove(me, id, which ?? '')
      return done()
    case 'GET kith ':
      return json(await campaigns.side(me, id))
    case 'PUT kith answer': {
      const { sessionId, intent } = await sent(request)
      if (typeof sessionId !== 'string' || !CODE.test(sessionId))
        throw new CampaignRefusal('notNext')
      return json(await campaigns.answer(me, id, sessionId, intent))
    }
    case 'POST kith link':
      return json(await campaigns.bring(me, id))
    case 'GET kith hearing':
      return json({ hearing: await campaigns.hearing(me, id) })
    case 'PUT kith hearing': {
      const { by, timezone } = await sent(request)
      return json({ hearing: await campaigns.hearing(me, id, by ?? null, timezone) })
    }
    case 'GET kith out':
      return json({ out: await campaigns.out(me, id) })
    // Never logged: nobody is told who added a line.
    case 'GET kith safety':
      return json({ safety: await campaigns.safety(me, id) })
    case 'POST kith safety':
      return json({ safety: await campaigns.safety(me, id, await sent(request)) })
    case 'POST kith wiki':
      return campaigns.wiki(me, id, request)
    default:
      break
  }
  const { stop } = campaigns
  if (stop === undefined || what !== 'stop' || which !== undefined) return null
  if (method === 'GET') return json({ stop: await stop.seen(me, id) })
  if (method === 'POST') {
    const told = await stop.press(me, id)
    return json({ stop: await stop.seen(me, id), told })
  }
  if (method === 'DELETE') {
    await stop.lift(me, id, Number(url.searchParams.get('at')))
    return json({ stop: await stop.seen(me, id) })
  }
  return null
}
