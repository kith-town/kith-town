import type { PersonId } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import {
  INVITE_CODE,
  INVITE_REFUSALS,
  inviteFacts,
  inviteOf,
  inviteTarget,
  joinAsPlayer,
  redeemInvite,
  resetInvite,
  takesInvites,
  type Refusal
} from '../../campaigns/invites.ts'
import type { Context } from 'hono'
import { CURRENT_ORIGIN } from '../../http/legacy-host.ts'
import { circleOf } from '../../circles/index.ts'
import { Id, body, json, keepAliveOf, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { SITE_IDS, type Site, siteSays } from '../../sites.ts'
import { syncSitesAfter } from '../../site-seats.ts'
import { ensureUser, getUser } from '../../db/users.ts'
import { db, schema } from '../../db/index.ts'
import { eq } from 'drizzle-orm'
import { campaignToRun } from './table-routes.ts'

/**
 * A table's invite link (`src/campaigns/invites.ts`). Whoever runs the table
 * reads it, minted on the first ask, and replaces it; anybody may read what a
 * code opens onto, signed in or not, so its page can say whose table it is;
 * and whoever follows it, signed in, takes a player's seat, here and on every
 * game site campaign linked to the table (`seatOnSites`). Only on kith.town's
 * own door. A linked site's own invite, followed there, seats its player here
 * through the gateway (`PUT /campaigns/{id}/seat`), which no other door takes.
 */
const InviteLink = z
  .object({
    code: z.string(),
    url: z.string().openapi({ description: 'The address to share: kith.town/invite/<code>.' })
  })
  .openapi('InviteLink')

const InvitePreview = z
  .object({
    campaign: z.object({ id: z.string(), name: z.string() }),
    gm: z.string().nullable().openapi({ description: 'Its GM’s name, when it has one.' }),
    game: z.string().nullable().openapi({ description: 'What it plays.' }),
    when: z.object({ startsAt: z.number().int(), intervalWeeks: z.number() }).nullable().openapi({
      description: 'Its regular time, when it has one: a session, and every how many weeks.'
    }),
    seatsLeft: z.number().int().nullable().openapi({ description: 'Null is no limit.' }),
    joining: z.enum(['seat', 'waitlist', 'full']).openapi({
      description:
        'What following it would do now: take a seat, join a forming campaign’s waitlist, or nothing, because a running one is full.'
    }),
    mine: z.enum(['in', 'held', 'waitlisted']).nullable().openapi({
      description:
        'Your own place, when you have one already; held until you’re let into its Discord server.'
    })
  })
  .openapi('InvitePreview')

const InviteJoined = z
  .object({
    campaignId: z.string(),
    outcome: z.enum(['seated', 'waitlisted', 'held', 'already']).openapi({
      description:
        'seated: on its roster (a forming campaign’s, among its signups); waitlisted: behind a forming campaign’s full seats; held: a forming campaign’s place, kept until you’re let into its Discord server; already: on it before, left as it was.'
    })
  })
  .openapi('InviteJoined')

const Code = z.object({ code: z.string().regex(INVITE_CODE) })

const linkRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/invite',
  summary: 'A campaign you run: its invite link, made the first time it’s asked for',
  request: { params: Id },
  responses: {
    200: json(InviteLink, 'Its invite link'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you run'),
    409: refusal('A test campaign, or one Kith doesn’t run')
  }
})

const resetRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/invite',
  middleware: [writeGuard] as const,
  summary: 'Replace a campaign’s invite link: the old one stops working, nobody seated leaves',
  request: { params: Id },
  responses: {
    200: json(InviteLink, 'Its new invite link'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith'),
    404: refusal('Not a campaign you run'),
    409: refusal('A test campaign, or one Kith doesn’t run'),
    415: refusal('Not JSON')
  }
})

const previewRoute = createRoute({
  method: 'get',
  path: '/invites/{code}',
  summary: 'The campaign an invite link seats you at, for anybody holding it',
  request: { params: Code },
  responses: {
    200: json(InvitePreview, 'Its campaign'),
    400: refusal('Not an invite code'),
    404: refusal('No such invite, or one that was replaced'),
    409: refusal('Its campaign has ended')
  }
})

const joinRoute = createRoute({
  method: 'post',
  path: '/invites/{code}',
  middleware: [writeGuard] as const,
  summary: 'Follow an invite link: take a player’s seat in its campaign',
  request: { params: Code },
  responses: {
    200: json(InviteJoined, 'In the campaign'),
    400: refusal('Not an invite code'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith'),
    404: refusal('No such invite, or one that was replaced'),
    409: refusal(
      'Its campaign has ended or is full, you were taken off it, or its server turned you away'
    ),
    415: refusal('Not JSON')
  }
})

const seatRoute = createRoute({
  method: 'put',
  path: '/campaigns/{id}/seat',
  middleware: [writeGuard] as const,
  summary:
    'A linked game site’s invite, followed: take a player’s seat at its Kith campaign. Only through a site’s gateway',
  request: {
    params: Id,
    ...body(
      z
        .object({
          invited: z.boolean().optional().openapi({
            description:
              'True when they followed the site’s invite just now; false when only their page there opened, on a site that still seats them: somebody who has left the campaign stays gone. Unset, from a site that can’t say yet, is false while Kith has them to take off that site, and true otherwise.'
          })
        })
        .strict()
    )
  },
  responses: {
    200: json(InviteJoined, 'In the campaign'),
    400: refusal('A malformed id'),
    401: refusal('No viewer named'),
    403: refusal('Not a game site'),
    404: refusal(
      'No such campaign, a test, one Kith doesn’t run, or one the site has nobody seated on'
    ),
    409: refusal('It has ended or is full, you were taken off it, or its server turned you away'),
    415: refusal('Not JSON'),
    500: refusal('Discord could not be asked about its server: ask again')
  }
})

/**
 * Seat whoever an invite gave a player's place on the table's linked sites
 * too, after the answer (the request's `waitUntil`): on a forming table as on
 * a running one, and again when they follow it again, so a site that missed
 * them the first time has them now. Not somebody waitlisted, or held at the
 * server's door. A request with no `waitUntil` (a test calling the app
 * directly) asks no site.
 */
function alsoOnSites(c: Context<V1Env>, campaignId: string, userId: PersonId, except?: Site) {
  const keepAlive = keepAliveOf(c)
  if (keepAlive) syncSitesAfter(c.env, campaignId, userId, keepAlive, { except })
}

const NOT_YOURS = 'Kith has no campaign here that you run.'
const NO_INVITES =
  'A test campaign, or one Kith.town doesn’t run, has no invite link. Add its players on the Party tab.'

/** An invite's refusal: one that isn't there is not found; one that is there but won't seat you, a conflict. */
const refuseInvite = (c: Context<V1Env>, why: Refusal) =>
  refuse(c, why === 'unknown' || why === 'revoked' ? 'not_found' : 'conflict', INVITE_REFUSALS[why])

const linkOf = (code: string) => ({ code, url: `${CURRENT_ORIGIN}/invite/${code}` })

export function inviteRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(linkRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    if (!(await takesInvites(c.env, campaign))) return refuse(c, 'conflict', NO_INVITES)
    return c.json(linkOf(await inviteOf(c.env, campaign.id, userId)), 200)
  })

  v1.openapi(resetRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    if (!(await takesInvites(c.env, campaign))) return refuse(c, 'conflict', NO_INVITES)
    return c.json(linkOf(await resetInvite(c.env, campaign.id, userId)), 200)
  })

  v1.openapi(previewRoute, async c => {
    const target = await inviteTarget(c.env, c.req.valid('param').code)
    if (!target.ok) return refuseInvite(c, target.why)
    const facts = await inviteFacts(c.env, target.campaign.id, c.get('userId') ?? undefined)
    if (!facts) return refuseInvite(c, 'unknown')
    return c.json({ campaign: target.campaign, gm: target.gm, ...facts }, 200)
  })

  v1.openapi(joinRoute, async c => {
    const userId = c.get('userId')!
    const joined = await redeemInvite(c.env, c.req.valid('param').code, userId)
    if (!joined.ok) return refuseInvite(c, joined.why)
    alsoOnSites(c, joined.campaignId, userId)
    return c.json({ campaignId: joined.campaignId, outcome: joined.outcome }, 200)
  })

  v1.openapi(seatRoute, async c => {
    const via = c.get('via')
    const site = SITE_IDS.find(id => via === `gateway:${id}`) as Site | undefined
    if (!site) return refuse(c, 'forbidden', 'Only a game site’s own invite seats somebody here.')
    const asked = c.get('userId')!
    const campaign = await db(c.env)
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, c.req.valid('param').id))
      .get()
    if (!campaign || !(await takesInvites(c.env, campaign)))
      return refuse(c, 'not_found', INVITE_REFUSALS.unknown)
    if (campaign.state === 'CONCLUDED') return refuseInvite(c, 'ended')
    // The gateway takes the site's word for who is asking; whether the table is
    // linked there and they are seated on it, Kith asks the site itself. The
    // site's own invite is its GM's say-so, as Kith's link is Kith's: replacing
    // Kith's link doesn't stop the site's, which is replaced on the site.
    const says = await siteSays(c.env, site, campaign.id, asked)
    if (says === 'away' || !says?.seated) return refuse(c, 'not_found', INVITE_REFUSALS.unknown)
    // Somebody a site seats may never have used Kith: their row, with no names yet.
    const userId = await ensureUser(c.env, asked)
    // An account whose address nobody confirmed, or deleted on the way: nobody to seat.
    if (!(await getUser(c.env, userId))) return refuse(c, 'not_found', INVITE_REFUSALS.unknown)
    const { invited } = c.req.valid('json')
    const joined = await joinAsPlayer(
      c.env,
      { campaignId: campaign.id, state: campaign.state, circleId: circleOf(campaign) },
      userId,
      undefined,
      { site, invited }
    )
    // Nobody has said no yet: the site asks again.
    if (!joined.ok && joined.why === 'retry') return refuse(c, 'internal', INVITE_REFUSALS.retry)
    if (!joined.ok) return refuseInvite(c, joined.why)
    // Seated already is no news to the other sites, and one of them may have been left since:
    // only an invite followed has them back there.
    if (joined.outcome !== 'already' || invited) alsoOnSites(c, joined.campaignId, userId, site)
    return c.json({ campaignId: joined.campaignId, outcome: joined.outcome }, 200)
  })
}
