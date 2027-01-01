import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import {
  INVITE_CODE,
  INVITE_REFUSALS,
  inviteFacts,
  inviteOf,
  inviteTarget,
  redeemInvite,
  resetInvite,
  shutByBlock,
  type Refusal
} from '../../campaigns/invites.ts'
import type { Context } from 'hono'
import { CURRENT_ORIGIN } from '../../http/legacy-host.ts'
import { Id, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { campaignToRun } from './table-routes.ts'

/**
 * A table's invite link (`src/campaigns/invites.ts`). Whoever runs the table
 * reads it, minted on the first ask, and replaces it; anybody may read what a
 * code opens onto, signed in or not, so its page can say whose table it is;
 * and whoever follows it, signed in, takes a player's seat. Only on kith.town's own door: one
 * followed on a game site is that site's ask (`src/sites/asks.ts`).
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
      description: 'Your own place, when you have one already. Never held any more.'
    })
  })
  .openapi('InvitePreview')

const InviteJoined = z
  .object({
    campaignId: z.string(),
    outcome: z.enum(['seated', 'waitlisted', 'held', 'already']).openapi({
      description:
        'seated: on its roster (a forming campaign’s, among its signups); waitlisted: behind a forming campaign’s full seats; already: on it before, left as it was. Never held any more.'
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
    409: refusal('One Kith doesn’t run')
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
    409: refusal('One Kith doesn’t run'),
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
    409: refusal('Its campaign has ended, or isn’t one you can join')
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
      'Its campaign has ended or is full, you were taken off it, or it isn’t one you can join'
    ),
    415: refusal('Not JSON')
  }
})

const NOT_YOURS = 'Kith has no campaign here that you run.'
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
    return c.json(linkOf(await inviteOf(c.env, campaign.id, userId)), 200)
  })

  v1.openapi(resetRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    return c.json(linkOf(await resetInvite(c.env, campaign.id, userId)), 200)
  })

  v1.openapi(previewRoute, async c => {
    const target = await inviteTarget(c.env, c.req.valid('param').code)
    if (!target.ok) return refuseInvite(c, target.why)
    const reader = c.get('userId')
    const shut = reader && (await shutByBlock(c.env, target.campaign.id, reader))
    if (shut) return refuseInvite(c, shut)
    const facts = await inviteFacts(c.env, target.campaign.id, reader ?? undefined)
    if (!facts) return refuseInvite(c, 'unknown')
    return c.json({ campaign: target.campaign, gm: target.gm, ...facts }, 200)
  })

  v1.openapi(joinRoute, async c => {
    const userId = c.get('userId')!
    const joined = await redeemInvite(c.env, c.req.valid('param').code, userId)
    if (!joined.ok) return refuseInvite(c, joined.why)
    return c.json({ campaignId: joined.campaignId, outcome: joined.outcome }, 200)
  })
}
