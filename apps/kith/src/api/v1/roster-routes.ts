import { leaveTable } from '../../campaigns/leave.ts'
import { currentPerson, ensureUser } from '../../db/users.ts'
import type { PersonId } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { circleOf } from '../../circles/index.ts'
import { InvalidCampaign } from '../../campaigns/write.ts'
import { LastGm, putMember, removeMember } from '../../campaigns/roster-write.ts'
import { gmOf } from '../../campaigns/roster.ts'
import { learnBots } from '../../campaigns/ghosts.ts'
import { settleUpcoming } from '../../campaigns/starting.ts'
import type { Env } from '../../env.ts'
import { avatarUrl } from '../../hub/people.ts'
import { canAct } from '../../hub/visibility.ts'
import { db, schema } from '../../db/index.ts'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { isFull } from '../../campaigns/forming-signup.ts'
import { waitingAsks } from '../../campaigns/join-requests.ts'
import { Id, body, json, keepAliveOf, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { syncSitesAfter } from '../../site-seats.ts'
import { RosterMembers } from './roster-schema.ts'
import { campaignToRun } from './table-routes.ts'

/**
 * A table's Party tab: who is on it, as GM or player, and their character.
 * Whoever runs the table (`canAct` in the campaign) adds, changes and removes
 * people, through the console's own `putMember` and `removeMember`, so each
 * change and its audit row land together. Anybody else is told there is no
 * such table.
 */
const SNOWFLAKE = /^\d{15,21}$/
const MemberParams = z.object({ id: z.string().min(1).max(80), userId: z.string().min(1).max(80) })

const membersRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/members',
  summary: 'Who is in a campaign you run, as GM or player',
  request: { params: Id },
  responses: {
    200: json(RosterMembers, 'Its roster'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you run')
  }
})

const putRoute = createRoute({
  method: 'put',
  path: '/campaigns/{id}/members/{userId}',
  middleware: [writeGuard] as const,
  summary:
    'Put somebody in a campaign, or change their role, character or ghost: anybody Kith.town knows, or any Discord id',
  request: {
    params: MemberParams,
    ...body(
      z
        .object({
          role: z.enum(['gm', 'player']).optional(),
          characterName: z
            .string()
            .trim()
            .max(100)
            .nullable()
            .optional()
            .openapi({ description: 'Empty or null clears it.' }),
          ghost: z.boolean().optional().openapi({
            description:
              'A ghost keeps the seat but is left out of everything that reaches the table. Never a GM.'
          })
        })
        .strict()
    )
  },
  responses: {
    200: json(RosterMembers, 'Its roster now'),
    400: refusal('Not a Discord id, or not a role'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    409: refusal('It would have no GM, or you’d stop being able to run it'),
    415: refusal('Not JSON')
  }
})

const removeRoute = createRoute({
  method: 'delete',
  path: '/campaigns/{id}/members/{userId}',
  middleware: [writeGuard] as const,
  summary: 'Take somebody off a campaign. What they answered and attended stays',
  request: { params: MemberParams },
  responses: {
    200: json(RosterMembers, 'Its roster now'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    409: refusal('It would have no GM, or you’d stop being able to run it')
  }
})

const NOT_YOURS = 'Kith.town has no campaign here that you run.'
const LOCKED_OUT =
  'That would take away your own say over this campaign. Ask whoever runs its circle, or make somebody else its GM first.'

const needsGm = (name: string) => `${name} needs a GM. Make somebody else GM first.`

/** The roster as `rosterRows` reads it (joined order), with each person's face. */
async function rosterOf(env: Env, campaignId: string) {
  const seated = await db(env)
    .select({ userId: schema.campaignMembers.userId })
    .from(schema.campaignMembers)
    .where(eq(schema.campaignMembers.campaignId, campaignId))
    .all()
  await learnBots(
    env,
    seated.map(row => row.userId)
  )
  const rows = await db(env)
    .select({
      userId: schema.campaignMembers.userId,
      role: schema.campaignMembers.role,
      characterName: schema.campaignMembers.characterName,
      username: schema.users.username,
      globalName: schema.users.globalName,
      avatar: schema.users.avatar,
      discordId: schema.users.discordId,
      ghost: schema.campaignMembers.ghost,
      bot: schema.users.bot
    })
    .from(schema.campaignMembers)
    .leftJoin(schema.users, eq(schema.campaignMembers.userId, schema.users.id))
    .where(eq(schema.campaignMembers.campaignId, campaignId))
    .orderBy(schema.campaignMembers.joinedAt)
    .all()
  const [asks, full, campaign] = await Promise.all([
    waitingAsks(env, campaignId),
    isFull(env, campaignId),
    db(env)
      .select({ accepting: schema.campaigns.acceptingSignups })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, campaignId))
      .get()
  ])
  return RosterMembers.parse({
    joining: asks.map(({ ask, person }) => ({ id: ask.id, person, askedAt: ask.askedAt })),
    full,
    acceptingSignups: campaign?.accepting === 1,
    asks: (await gmOf(env, campaignId)) ?? null,
    signups: await signedUp(env, campaignId, new Set(seated.map(row => row.userId))),
    members: rows.map(r => ({
      person: {
        id: r.userId,
        name: r.globalName ?? r.username ?? 'Someone',
        avatarUrl: avatarUrl(r.discordId, r.avatar ?? null)
      },
      role: r.role,
      characterName: r.characterName,
      ghost: r.ghost === 1,
      bot: r.bot === 1
    }))
  })
}

/**
 * Everybody signed up to a campaign still forming who isn't on its roster yet,
 * those with a place first, then the queue in its own order, then the interested.
 */
async function signedUp(env: Env, campaignId: string, onRoster: Set<PersonId>) {
  const { campaigns, signups, users } = schema
  const rows = await db(env)
    .select({
      userId: signups.userId,
      state: signups.state,
      characterName: signups.characterName,
      username: users.username,
      globalName: users.globalName,
      avatar: users.avatar,
      discordId: users.discordId
    })
    .from(signups)
    .innerJoin(campaigns, eq(campaigns.id, signups.targetId))
    .leftJoin(users, eq(users.id, signups.userId))
    .where(
      and(
        eq(signups.targetType, 'campaign_forming'),
        eq(signups.targetId, campaignId),
        eq(campaigns.state, 'FORMING'),
        inArray(signups.state, ['in', 'waitlisted', 'interested'])
      )
    )
    .orderBy(asc(signups.position), asc(signups.createdAt), asc(signups.userId))
    .all()
  const order = ['in', 'waitlisted', 'interested']
  return rows
    .filter(row => !onRoster.has(row.userId))
    .map(row => ({
      person: {
        id: row.userId,
        name: row.globalName ?? row.username ?? 'Someone',
        avatarUrl: avatarUrl(row.discordId, row.avatar ?? null)
      },
      characterName: row.characterName,
      state: row.state
    }))
    .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))
}

/**
 * Whether a change to the actor's own row would leave them unable to run the
 * table: they are taking themselves off it, or out of its GMs, and nothing
 * else (its circle) lets them run it.
 */
async function locksOut(
  env: Env,
  actor: PersonId,
  campaign: { id: string; circleId: string | null },
  userId: PersonId,
  leavesGms: boolean
): Promise<boolean> {
  if (userId !== actor || !leavesGms) return false
  return !(await canAct(env, actor, { circleId: circleOf(campaign) }).catch(() => false))
}

function roster(c: Context<V1Env>, members: Awaited<ReturnType<typeof rosterOf>>) {
  return c.json(members, 200)
}

export function rosterRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(membersRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    return roster(c, await rosterOf(c.env, campaign.id))
  })

  v1.openapi(putRoute, async c => {
    const actor = c.get('userId')!
    const { id, userId: named } = c.req.valid('param')
    const campaign = await campaignToRun(c.env, id, actor)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    // One of Kith's people by their own id, or anybody by their Discord id.
    const known = await db(c.env)
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.id, named))
      .get()
    if (!known && !SNOWFLAKE.test(named))
      return refuse(
        c,
        'invalid',
        'That isn’t a Discord id: it’s a long number, from Copy User ID in Discord.'
      )
    const userId = known?.id ?? (await ensureUser(c.env, named))
    const edit = c.req.valid('json')
    if (await locksOut(c.env, actor, campaign, userId, edit.role === 'player'))
      return refuse(c, 'conflict', LOCKED_OUT)
    const seatOf = () =>
      db(c.env)
        .select({ role: schema.campaignMembers.role, ghost: schema.campaignMembers.ghost })
        .from(schema.campaignMembers)
        .where(
          and(
            eq(schema.campaignMembers.campaignId, campaign.id),
            eq(schema.campaignMembers.userId, userId)
          )
        )
        .get()
    const playing = (row: Awaited<ReturnType<typeof seatOf>>) =>
      row?.role === 'player' && row.ghost !== 1
    /** Whose answers a session counts: anybody on it but a ghost. */
    const counted = (row: Awaited<ReturnType<typeof seatOf>>) =>
      row !== undefined && row.ghost !== 1
    const before = await seatOf()
    try {
      await putMember(
        c.env,
        campaign.id,
        {
          userId,
          ...(edit.role === undefined ? {} : { role: edit.role }),
          ...(edit.characterName === undefined
            ? {}
            : { characterName: edit.characterName ? edit.characterName : null }),
          ...(edit.ghost === undefined ? {} : { ghost: edit.ghost })
        },
        actor,
        // Somebody else runs a tracked one, and Kith.town asks nobody about it.
        campaign.kind === 'run'
      )
    } catch (error) {
      if (error instanceof LastGm) return refuse(c, 'conflict', needsGm(campaign.name))
      if (error instanceof InvalidCampaign) return refuse(c, 'invalid', error.message)
      throw error
    }
    // Playing here now, and not before (new, a GM made a player, a ghost brought
    // back): playing on its linked game sites' campaigns too. As written, so a
    // bot Kith made a ghost isn't.
    const keepAlive = keepAliveOf(c)
    const after = await seatOf()
    // Whose answers count has changed: an "I can't make it" from a new ghost holds nothing up.
    if (counted(before) !== counted(after)) await settleUpcoming(c.env, campaign.id, 'leave')
    if (keepAlive && !playing(before) && playing(after))
      syncSitesAfter(c.env, campaign.id, userId, keepAlive)
    return roster(c, await rosterOf(c.env, campaign.id))
  })

  v1.openapi(removeRoute, async c => {
    const actor = c.get('userId')!
    const { id, userId: named } = c.req.valid('param')
    const campaign = await campaignToRun(c.env, id, actor)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    // A page open since before may name them by an id they had then.
    const userId = await currentPerson(c.env, named)
    if (await locksOut(c.env, actor, campaign, userId, true))
      return refuse(c, 'conflict', LOCKED_OUT)
    // A player's signup goes with their seat, or the table would start with them on it again.
    const left = await leaveTable(c.env, campaign.id, userId, { actor })
    if (left === 'runs' || left === 'ended')
      try {
        await removeMember(c.env, campaign.id, userId, actor, { keepGm: campaign.kind === 'run' })
      } catch (error) {
        if (error instanceof LastGm) return refuse(c, 'conflict', needsGm(campaign.name))
        throw error
      }
    // So does that of one who ran it, once they may go, and any seat a start gave them for it.
    if (left === 'runs') await leaveTable(c.env, campaign.id, userId, { actor })
    // Off its linked game sites' campaigns too.
    const keepAlive = keepAliveOf(c)
    if (keepAlive && left !== 'unqueued' && left !== 'not-there')
      syncSitesAfter(c.env, campaign.id, userId, keepAlive, { change: 'gaveUp' })
    return roster(c, await rosterOf(c.env, campaign.id))
  })
}
