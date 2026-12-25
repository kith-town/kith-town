import { discordOf, ensureUser } from '../db/users.ts'
import { WorkerEntrypoint } from 'cloudflare:workers'
import { Hono } from 'hono'
import type { Env } from '../env.ts'
import { v1Routes } from '../api/v1/routes.ts'
import { otherDoorRefusal, siteTabsAllow } from '../api/doors.ts'
import { CampaignChange } from '../api/v1/site-contract.ts'
import { bringOnto, hasSignedIn, linkedFromSite, SIGN_IN_BUDGET_MS } from '../backport.ts'
import { copyFor, sendCopiesAfter } from '../campaign-copy.ts'
import { AskRefused, changeLinked, linkedCopy } from '../site-asks.ts'
import { linkBetween } from '../site-links.ts'
import {
  SiteCampaignClash,
  SiteCampaignUnfit,
  SiteCampaignUnsure,
  siteCampaign,
  siteCampaignInput,
  tablesToLink
} from '../site-campaigns.ts'
import { isOff } from '../privacy/switch-off.ts'
import { forgetCharactersOf } from '../privacy/characters.ts'
import { InvalidCampaign } from '../campaigns/write.ts'
import { siteCampaignChanged, siteChangeInput } from '../site-changed.ts'
import { siteCampaignGone } from '../site-gone.ts'
import { KITH_ID, type Site, TAKES_WITHOUT_DISCORD } from '../sites.ts'
import { isStandIn } from '../people.ts'
import { kithPersonOf } from '../site-names.ts'
import { kithAuth } from '../console/hand-off.ts'
import { AUTH_PATHS } from '@kithtown/worker/auth'

/** Where a site's Worker relays its own sign-in page's email routes. */
const RELAY_PATH = AUTH_PATHS.relay ?? '/auth/relay/'

/**
 * KithGateway: Kith's second door, for its sister sites (phase 12). A site's
 * Worker binds to it as a service (`services: [{ binding: "KITH", service:
 * "kith", entrypoint: "KithGateway", props: { site: "<name>" } }]`) and calls
 * `/v1` through it with `@kithtown/client`'s client, as the person it signed in
 * (through Kith, by Discord, Google or email). Nothing on the internet reaches it: only a Worker in Kith's own
 * Cloudflare account that names it in its bindings.
 *
 * It answers the same `/v1` as kith.town, through the same functions, for the
 * viewer the site names, so `canSee`/`canAct` decide everything as they do on
 * the site. What it takes on trust is who that viewer is, so it carries less:
 * what a player reads, and only the writes a player makes with a button. Running a
 * table or a circle stays on kith.town, behind Kith's own sign-in.
 */

/** The sister sites a binding may name. A site joins here, by pull request. */
export const GATEWAY_SITES: ReadonlySet<string> = new Set(['salvageunion', 'duality-town'])

/**
 * The header a site names its signed-in person in: their Discord id, or
 * `account:<id>` without Discord. The same
 * as `KITH_VIEWER_HEADER` in @kithtown/client (test/gateway.test.ts holds them together).
 */
export const VIEWER_HEADER = 'kith-viewer'

/**
 * The reads a site may make for its person: what a player sees. Whoever runs a
 * table or circle reads its plan, member list, record, settings, changes and door
 * only on kith.town, since the gateway takes the site's word for who is asking.
 */
const PLAYER_READS: ReadonlyArray<RegExp> = [
  /^\/me$/,
  /^\/me\/agenda$/,
  /^\/session$/,
  /^\/circles\/[^/]+$/,
  /^\/circles\/[^/]+\/games$/,
  /^\/campaigns$/,
  /^\/campaigns\/[^/]+$/,
  /^\/campaigns\/[^/]+\/(roster|sessions|table)$/,
  /^\/sessions\/[^/]+$/,
  /^\/polls\/[^/]+$/,
  /^\/surveys\/[^/]+$/,
  /^\/listings$/,
  /^\/listings\/[^/]+\/[^/]+$/,
  /^\/tables\/[^/]+\/[^/]+$/,
  /^\/tables\/[^/]+\/[^/]+\/pages\/[^/]+$/,
  /^\/games$/,
  /^\/copy$/,
  /^\/homes$/,
  /^\/homes\/[^/]+$/,
  /^\/homes\/[^/]+\/(stop|conduct)$/,
  /^\/circle-pages\/[^/]+$/,
  /^\/agenda$/,
  /^\/directory\/campaigns$/
]

/**
 * A person a site may name: a Discord id, or `account:<id>` for one who
 * signed up by email or Google. A site's account tied to Kith's is named the
 * same there (`kithtown/worker/auth`), so the site passes on who signed in.
 */
const PERSON = /^(?:\d{17,20}|account:[A-Za-z0-9_-]{1,64})$/

type Code = 'invalid' | 'forbidden' | 'not_found' | 'conflict'
const STATUS: Record<Code, number> = { invalid: 400, forbidden: 403, not_found: 404, conflict: 409 }
const refuse = (code: Code, message: string) =>
  Response.json({ error: { code, message } }, { status: STATUS[code] })

/** The site a binding names, if it is one Kith knows. */
export function siteOf(props: unknown): Site | undefined {
  const site = (props as { site?: unknown } | undefined)?.site
  return typeof site === 'string' && GATEWAY_SITES.has(site) ? (site as Site) : undefined
}

/**
 * May a gateway caller make this request at all, before `/v1` reads it: what
 * any other door takes, and of the reads only what a player sees; and the
 * campaign's lines and veils and its wiki (`siteTabsAllow`), which no other door has.
 */
export function gatewayAllows(method: string, path: string): boolean {
  return gatewayRefusal(method, path) === undefined
}

/** Why the gateway won't carry this request, or nothing when it will. */
function gatewayRefusal(method: string, path: string): string | undefined {
  if (siteTabsAllow(method, path)) return undefined
  if (
    (method === 'GET' || method === 'HEAD') &&
    !PLAYER_READS.some(pattern => pattern.test(path))
  ) {
    return 'Through the gateway, Kith.town shows what a player sees. Whoever runs a campaign reads the rest on kith.town.'
  }
  return otherDoorRefusal(method, path)
}

/** One request through the gateway, for the site its binding names. */
export async function gatewayFetch(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  props: unknown
): Promise<Response> {
  const site = siteOf(props)
  if (!site) return refuse('forbidden', 'This binding names no site Kith.town knows.')

  const url = new URL(request.url)
  // The site's own sign-in page, relayed: email and password checked here, a
  // pass for that site back (`@kithtown/worker/auth` `relay`). The site is the
  // one its binding names, never one the request says.
  if (url.pathname.startsWith(RELAY_PATH)) return kithAuth(env).relay(request, { site, ctx })
  if (!url.pathname.startsWith('/v1/')) return refuse('not_found', 'No such route.')
  const path = url.pathname.slice('/v1'.length)
  const named = request.headers.get(VIEWER_HEADER) ?? undefined
  if (named !== undefined && !PERSON.test(named))
    return refuse('invalid', `${VIEWER_HEADER} is a Discord id or a Kith.town account.`)
  // Only a site that names people as Kith does says `account:<Kith's id>`; any other's is its own.
  if (named !== undefined && isStandIn(named) && !TAKES_WITHOUT_DISCORD.has(site))
    return refuse('invalid', `${VIEWER_HEADER} is a Discord id.`)
  // A site names somebody without Discord by their Kith sign-in account: read
  // as whoever that is now (the Discord they attached since, say). A name Kith
  // has no sign-in account for (an account born on the site alone) is nobody
  // here: it reads what anybody may, and makes nothing.
  const known = named === undefined ? undefined : await kithPersonOf(env, named)
  const viewer = known ?? undefined
  if (path === SITE_CAMPAIGNS) {
    if (request.method !== 'GET' && request.method !== 'POST')
      return refuse('not_found', 'No such route.')
    // Said to the reading site too: it starts no campaign for somebody Kith would keep none for.
    if (known === null) return refuse('forbidden', 'Kith.town has no such account.')
    // Named by a Discord id, they may be only a row a roster made: no campaign shows to that.
    if (request.method === 'GET' && viewer !== undefined && !(await hasSignedIn(env, viewer)))
      return refuse('forbidden', 'They have never signed in to Kith.town.')
    if (request.method === 'GET' && viewer !== undefined && (await isOff(env, viewer)))
      return refuse('forbidden', 'That Kith.town account is deactivated until they sign in again.')
    if (request.method === 'GET')
      return Response.json({
        campaigns: viewer === undefined ? [] : await tablesToLink(env, viewer)
      })
    // A table its site would refuse to link (its GM no Discord id there) is never made.
    if (
      known !== undefined &&
      !TAKES_WITHOUT_DISCORD.has(site) &&
      (await discordOf(env, known)) === null
    )
      return refuse('forbidden', 'This site does not take Kith.town accounts without Discord yet.')
    return siteCampaignFetch(request, env, ctx, site, viewer)
  }

  if (path === FORGET_CHARACTERS) {
    if (request.method !== 'POST') return refuse('not_found', 'No such route.')
    if (named === undefined) return refuse('invalid', `Name the person in ${VIEWER_HEADER}.`)
    const body = (await request.json().catch(() => undefined)) as { names?: unknown } | null
    const names = body?.names
    if (!Array.isArray(names) || !names.every(name => typeof name === 'string'))
      return refuse('invalid', 'names is a list of character names.')
    // An account born on the site alone is nobody here, and plays nobody.
    if (viewer !== undefined) await forgetCharactersOf(env, viewer, site, names)
    return new Response(null, { status: 204 })
  }

  if (path === SITE_CAMPAIGN_GONE) {
    if (request.method !== 'POST') return refuse('not_found', 'No such route.')
    if (named === undefined) return refuse('invalid', `Name the GM in ${VIEWER_HEADER}.`)
    const body = (await request.json().catch(() => undefined)) as { campaignId?: unknown } | null
    if (typeof body?.campaignId !== 'string' || !KITH_ID.test(body.campaignId))
      return refuse('invalid', "campaignId is Kith.town's id for the campaign.")
    if (viewer === undefined) return Response.json({ outcome: 'kept' })
    return Response.json(await siteCampaignGone(env, site, body.campaignId, viewer))
  }

  if (path === SITE_CAMPAIGN_CHANGED) {
    if (request.method !== 'POST') return refuse('not_found', 'No such route.')
    if (named === undefined) return refuse('invalid', `Name the GM in ${VIEWER_HEADER}.`)
    const change = siteChangeInput(await request.json().catch(() => undefined))
    if (typeof change === 'string') return refuse('invalid', change)
    if (viewer === undefined) return Response.json({ outcome: 'none' })
    const answer = await siteCampaignChanged(env, site, viewer, change).catch((error: unknown) => {
      if (error instanceof InvalidCampaign) return error
      throw error
    })
    if (answer instanceof InvalidCampaign) return refuse('invalid', answer.message)
    // Handed on while hidden, it is shown at once to a new GM who has signed in.
    if (answer.outcome === 'changed' && change.gm !== undefined) {
      const gm = await kithPersonOf(env, change.gm)
      if (gm !== null) ctx.waitUntil(bringOnto(env, gm, new Date(), Date.now() + SIGN_IN_BUDGET_MS))
    }
    return Response.json(answer)
  }

  const linked = LINKED.exec(path)
  if (linked) {
    const [, link = '', changes] = linked
    return linkedFetch(request, env, ctx, {
      site,
      link,
      changes: changes !== undefined,
      named,
      viewer
    })
  }

  const refused = gatewayRefusal(request.method, path)
  if (refused) return refuse('forbidden', refused)

  const app = new Hono<{ Bindings: Env }>()
  app.route('/v1', v1Routes({ via: `gateway:${site}`, viewer: async () => viewer }))
  app.all('*', () => refuse('not_found', 'No such route.'))
  return app.fetch(pressWithBody(request, path), env, ctx)
}

/**
 * A stop sign an older client presses with no body, as the empty JSON `/v1`
 * asks of a write (a guard against other pages, which no Worker is). Only the
 * press: lifting one with nothing named would lift them all.
 */
function pressWithBody(request: Request, path: string): Request {
  if (request.method !== 'POST' || request.body !== null) return request
  if (!/^\/homes\/[^/]+\/stop$/.test(path)) return request
  const headers = new Headers(request.headers)
  headers.set('content-type', 'application/json')
  return new Request(request.url, { method: 'POST', headers, body: '{}' })
}

/**
 * `POST /v1/forget-characters` `{ names }`, as somebody deleting their account
 * on the site: their characters from there go from here
 * (`src/privacy/characters.ts`), and never another site's.
 */
export const FORGET_CHARACTERS = '/forget-characters'

/**
 * `POST /v1/site-campaign-gone` `{ campaignId }`, as the GM who deleted the
 * site's campaign linked to it (`src/site-gone.ts`).
 */
export const SITE_CAMPAIGN_GONE = '/site-campaign-gone'

/**
 * `POST /v1/site-campaign-changed` `{ siteCampaignId, campaignId?, name?, gm? }`,
 * as the GM who renamed the site's campaign or handed it on (`src/site-changed.ts`).
 */
export const SITE_CAMPAIGN_CHANGED = '/site-campaign-changed'

/**
 * The one write a site makes as a GM: its new campaign's Kith side
 * (`src/site-campaigns.ts`). Read (`GET`), the tables they run that it may be
 * instead, by id and name alone: `{ campaigns: [{ campaignId, name }] }` (`403` for
 * somebody who has never signed in to Kith, or a deleted account).
 */
export const SITE_CAMPAIGNS = '/site-campaigns'

/**
 * `POST /v1/site-campaigns` `{ siteCampaignId, name, campaignId? }`, as the GM who made it
 * on the site: the table that stands for it on Kith (`201` made, `200` made
 * before, `409` another GM's, or a picked table that can't be, `503` when
 * a site can't say whether it can). `campaignId` is
 * the table they picked from the `GET`; without it Kith makes one. The one exception to the gateway's reads and
 * a player's own answers (`src/api/doors.ts`): it makes only a hidden table
 * for the GM who asks, or links one they run, never runs one. A site calls it once its campaign is
 * saved, since the link may be asked for at once. Then, after the answer, Kith shows it to a GM who has signed in
 * and asks the site to link it.
 */
async function siteCampaignFetch(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  site: Site,
  named: string | undefined
): Promise<Response> {
  if (named === undefined) return refuse('invalid', `Name the GM in ${VIEWER_HEADER}.`)
  const body: unknown = await request.json().catch(() => undefined)
  const input = siteCampaignInput(body)
  if (typeof input === 'string') return refuse('invalid', input)
  // A GM who may never have opened Kith: the table is a person's, whom they are when they do.
  const viewer = await ensureUser(env, named)
  const answer = await siteCampaign(env, site, viewer, input).catch((error: unknown) => {
    if (error instanceof SiteCampaignClash || error instanceof SiteCampaignUnfit) return error
    // Over 500, so a site tries again as it does when Kith is away.
    if (error instanceof SiteCampaignUnsure)
      return Response.json({ error: { code: 'internal', message: error.message } }, { status: 503 })
    throw error
  })
  if (answer instanceof Response) return answer
  if (answer instanceof Error) return refuse('conflict', answer.message)
  const { campaignId, created } = answer
  const status = created ? 201 : 200
  const { side, siteCampaignId, name } = input
  // It has said all Kith would ask, so a GM who has signed in has it linked by this answer.
  if (side !== undefined && (await hasSignedIn(env, viewer)) && !(await isOff(env, viewer))) {
    await linkedFromSite(env, site, viewer, { campaignId, siteCampaignId, name, side })
    const link = await linkBetween(env, site, campaignId)
    const copy = link && (await copyFor(env, link.id))
    sendCopiesAfter(env, work => ctx.waitUntil(work))
    return Response.json({ campaignId, ...(copy ? { copy } : {}) }, { status })
  }
  ctx.waitUntil(bringOnto(env, viewer, new Date(), Date.now() + SIGN_IN_BUDGET_MS))
  return Response.json({ campaignId }, { status })
}

/** A linked campaign, by its copy's `link`: `/site-campaigns/{link}` and `/changes` (`src/site-asks.ts`). */
const LINKED = /^\/site-campaigns\/([A-Za-z0-9-]{1,64})(\/changes)?$/

async function linkedFetch(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  asked: {
    site: Site
    link: string
    changes: boolean
    named: string | undefined
    viewer: string | undefined
  }
): Promise<Response> {
  const { site, link, changes, named, viewer } = asked
  if (request.method !== (changes ? 'POST' : 'GET')) return refuse('not_found', 'No such route.')
  try {
    if (!changes) {
      const holds = Number(new URL(request.url).searchParams.get('holds') ?? Number.NaN)
      return Response.json(
        await linkedCopy(env, site, link, Number.isSafeInteger(holds) ? holds : undefined)
      )
    }
    if (named === undefined) return refuse('invalid', `Name the person in ${VIEWER_HEADER}.`)
    if (viewer === undefined) return refuse('forbidden', 'Kith.town has no such account.')
    const change = CampaignChange.safeParse(await request.json().catch(() => undefined))
    if (!change.success)
      return refuse('invalid', change.error.issues[0]?.message ?? 'No such change.')
    const changed = await changeLinked(env, site, link, viewer, change.data)
    sendCopiesAfter(env, work => ctx.waitUntil(work))
    return Response.json(changed)
  } catch (error) {
    if (error instanceof AskRefused) return refuse(error.code, error.message)
    // Answered, not thrown: a site takes a call that never came back for one that changed nothing.
    console.error(`${site} asked of a campaign it keeps a copy of, and it failed`, link, error)
    if (changes) sendCopiesAfter(env, work => ctx.waitUntil(work))
    return Response.json(
      { error: { code: 'internal', message: 'Kith.town couldn’t finish that.' } },
      { status: 500 }
    )
  }
}

export class KithGateway extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Promise<Response> {
    return gatewayFetch(request, this.env, this.ctx, (this.ctx as { props?: unknown }).props)
  }
}
