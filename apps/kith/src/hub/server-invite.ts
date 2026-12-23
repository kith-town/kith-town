import { and, eq, isNull, ne, notExists, sql } from 'drizzle-orm'
import { FIRST_CIRCLE_ID, circleById } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_KEYS, getSetting, requireGuildId } from '../db/settings.ts'
import { discordOf } from '../db/users.ts'
import { throughGovernor } from '../discord/governor.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import {
  asDiscordFailure,
  createInvite,
  isMissingPermission,
  isUnknownMember,
  revokeInvite
} from '../discord/rest.ts'
import { memberOf } from '../discord/to-person.ts'
import type { Env } from '../env.ts'
import { type ArmedJob, rearm, rearmStatement, rearmStatements } from '../jobs/arm.ts'
import { placeJob } from '../jobs/place.ts'
import { inviteJob, serverKey } from '../jobs/invite.ts'
import { circleTarget, track } from '../obs/funnel.ts'
import { tellAdminOnce } from '../obs/tell-admin.ts'
import type { PersonId } from '../people.ts'
import { schedulingChannel } from '../projection/staging.ts'
import { roleJob } from './game-role.ts'

/**
 * The invite to a circle's Discord server, for somebody in one of its campaigns.
 *
 * Jrvs, 2026-12-22: people ask to join, or are invited, and whoever runs the
 * campaign approves; "doing so invites them to the discord if they have signed
 * up with discord, automatically invites them if they add discord later". So the
 * campaign is what lets somebody in, and the server follows: a place in a
 * campaign, a Discord added to an account, or a server connected to a circle each
 * arm `inviteJob`, which makes them a single-use invite unless they are in the
 * server already. Kith.town shows it on the campaign's page and in their Inbox, and gives
 * the campaign's role once they arrive. Somebody without Discord, and a circle
 * without a server, have nothing here and miss nothing.
 *
 * An invite is a link, never a seat in the server: Kith's sign-in asks for
 * `identify` only, so it holds no token that could add them itself.
 */
type Request = typeof schema.serverRequests.$inferSelect

/** How long an invite works for. A new one is made on the campaign's page if it runs out. */
const INVITE_SECONDS = 7 * 86_400

const now = () => Math.floor(Date.now() / 1000)

const thisRequest = (userId: PersonId, circleId: string) =>
  and(eq(schema.serverRequests.userId, userId), eq(schema.serverRequests.circleId, circleId))

export function requestOf(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<Request | undefined> {
  return db(env).select().from(schema.serverRequests).where(thisRequest(userId, circleId)).get()
}

const circleOfRow = sql<string>`coalesce(${schema.campaigns.circleId}, ${FIRST_CIRCLE_ID})`

/**
 * Who is in the live campaigns of a circle, or which one person is in anywhere: on
 * the roster, or signed up (the waitlist too, whom its GM has said yes to). Never a
 * ghost, nor somebody only Interested.
 */
async function placesIn(
  env: Env,
  by: { circleId?: string; campaignId?: string; userId?: PersonId }
) {
  const d = db(env)
  const { campaignMembers, campaigns, signups } = schema
  const live = and(
    ne(campaigns.state, 'CONCLUDED'),
    isNull(campaigns.offAt),
    by.campaignId === undefined ? undefined : eq(campaigns.id, by.campaignId),
    by.circleId === undefined ? undefined : sql`${circleOfRow} = ${by.circleId}`
  )
  const [seats, claims] = await Promise.all([
    d
      .select({
        userId: campaignMembers.userId,
        campaignId: campaignMembers.campaignId,
        circleId: circleOfRow
      })
      .from(campaignMembers)
      .innerJoin(campaigns, eq(campaigns.id, campaignMembers.campaignId))
      .where(
        and(
          live,
          eq(campaignMembers.ghost, 0),
          by.userId === undefined ? undefined : eq(campaignMembers.userId, by.userId)
        )
      )
      .all(),
    d
      .select({
        userId: signups.userId,
        campaignId: signups.targetId,
        circleId: circleOfRow
      })
      .from(signups)
      .innerJoin(campaigns, eq(campaigns.id, signups.targetId))
      .where(
        and(
          live,
          eq(campaigns.state, 'FORMING'),
          eq(signups.targetType, 'campaign_forming'),
          sql`${signups.state} IN ('in', 'waitlisted')`,
          // Made a ghost since: the signup is still there, the player isn't.
          notExists(
            d
              .select({ one: sql`1` })
              .from(campaignMembers)
              .where(
                and(
                  eq(campaignMembers.campaignId, signups.targetId),
                  eq(campaignMembers.userId, signups.userId),
                  eq(campaignMembers.ghost, 1)
                )
              )
          ),
          by.userId === undefined ? undefined : eq(signups.userId, by.userId)
        )
      )
      .all()
  ])
  return [...seats, ...claims]
}

/** Somebody has a Discord now: the servers of the campaigns they are in, and those campaigns' roles. */
export async function inviteEverywhere(env: Env, userId: PersonId): Promise<void> {
  const places = await placesIn(env, { userId })
  // Made one with somebody who is in a campaign they asked to join: that answers it.
  const { joinRequests } = schema
  const asks = await db(env)
    .select({ campaignId: joinRequests.campaignId })
    .from(joinRequests)
    .where(and(eq(joinRequests.userId, userId), eq(joinRequests.state, 'pending')))
    .all()
  await rearm(db(env), [
    ...[...new Set(places.map(place => place.circleId))].map(id => inviteJob(userId, id)),
    ...[...new Set(places.map(place => place.campaignId))].map(id => roleJob(userId, id)),
    ...asks.map(ask => placeJob(userId, ask.campaignId, 'counted'))
  ])
}

/** Whose unused invites to look at again, once a campaign of the circle starts or ends: it may have been all they had there. */
export async function unusedInvites(env: Env, circleId: string): Promise<ArmedJob[]> {
  const { serverRequests } = schema
  const rows = await db(env)
    .select({ userId: serverRequests.userId })
    .from(serverRequests)
    .where(
      and(
        eq(serverRequests.circleId, circleId),
        isNull(serverRequests.joinedAt),
        sql`${serverRequests.inviteCode} IS NOT NULL`,
        sql`${serverRequests.inviteExpiresAt} > ${now()}`
      )
    )
    .all()
  return rows.map(({ userId }) => inviteJob(userId, circleId))
}

/** A circle has a server now: whoever is in its campaigns already. */
export async function inviteEverybody(env: Env, circleId: string): Promise<void> {
  const people = new Set((await placesIn(env, { circleId })).map(place => place.userId))
  await rearm(
    db(env),
    [...people].map(userId => inviteJob(userId, circleId))
  )
}

/** A campaign moves to another circle: whoever is in it, for the batch that moves it. */
export async function movingWith(
  env: Env,
  campaignId: string,
  toCircleId: string
): Promise<ArmedJob[]> {
  const people = new Set((await placesIn(env, { campaignId })).map(place => place.userId))
  return [...people].map(userId => inviteJob(userId, toCircleId))
}

/** A campaign gets a role, or another one: for whoever is in it already, for the batch that saves it. */
export async function rolesFor(env: Env, campaignId: string): Promise<ArmedJob[]> {
  const people = new Set((await placesIn(env, { campaignId })).map(place => place.userId))
  return [...people].map(userId => roleJob(userId, campaignId))
}

/** Asked as the bot, in the circle's server. Throws when Discord can't answer, which is not a "no". */
async function inServer(env: Env, userId: PersonId, circleId: string): Promise<boolean> {
  const guildId = await requireGuildId(env, circleId)
  try {
    await throughGovernor(env, guildId, () => memberOf(env, guildId, userId))
    return true
  } catch (error) {
    if (isUnknownMember(error)) return false
    throw error
  }
}

export type Invited =
  /** No Discord of theirs, no server of the circle's, or no campaign of theirs in it. */
  | 'nothing-to-do'
  | 'in-server'
  | 'invited'
  /** Discord won't let Kith make one: the circle's admin is told. */
  | 'refused'

/**
 * The job. Discord failing to answer throws, so it is tried again; Kith not being
 * allowed to make an invite is told to whoever runs the circle instead.
 */
export async function inviteToServer(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<Invited> {
  if ((await discordOf(env, userId)) === null) return 'nothing-to-do'
  if (!(await getSetting<string>(env, SETTING_KEYS.guildId, circleId))) return 'nothing-to-do'
  if ((await placesIn(env, { circleId, userId })).length === 0) {
    // Out of the last one since: an invite they never used goes too.
    await dropInvite(env, userId, circleId)
    return 'nothing-to-do'
  }
  const request = await requestOf(env, userId, circleId)
  if (await inServer(env, userId, circleId)) {
    if (request && request.joinedAt === null) await markJoined(env, request)
    return 'in-server'
  }
  if (request?.joinedAt == null && inviteStillWorks(request)) return 'invited'
  const invite = await mintInvite(env, circleId)
  if ('reason' in invite) {
    // Kept without one, so the campaign's page makes it once Kith may: over an old answer
    // at the server's door, and for somebody who has left the server, too.
    await db(env)
      .insert(schema.serverRequests)
      .values({ userId, circleId, state: 'approved', decidedAt: now() })
      .onConflictDoUpdate({
        target: [schema.serverRequests.userId, schema.serverRequests.circleId],
        set: { state: 'approved', joinedAt: null, updatedAt: sql`(unixepoch())` }
      })
    await track(env, 'door.asked', {
      userId,
      target: circleTarget(circleId),
      detail: invite.reason
    })
    await tellNoInvites(env, circleId, invite.reason)
    return 'refused'
  }
  await keepInvite(env, userId, circleId, invite)
  await track(env, 'door.let-in', { userId, target: circleTarget(circleId) })
  return 'invited'
}

const inviteStillWorks = (request: Request | undefined) =>
  request !== undefined && request.inviteCode !== null && (request.inviteExpiresAt ?? 0) > now()

async function keepInvite(
  env: Env,
  userId: PersonId,
  circleId: string,
  invite: { code: string; expiresAt: number }
): Promise<void> {
  const { serverRequests } = schema
  const row = {
    state: 'approved' as const,
    inviteCode: invite.code,
    inviteExpiresAt: invite.expiresAt,
    joinedAt: null
  }
  await db(env)
    .insert(serverRequests)
    .values({ userId, circleId, ...row, decidedAt: now() })
    .onConflictDoUpdate({
      target: [serverRequests.userId, serverRequests.circleId],
      set: {
        ...row,
        // Invited again after leaving the server is invited afresh.
        decidedAt: sql`CASE WHEN ${serverRequests.joinedAt} IS NULL AND ${serverRequests.state} = 'approved'
          THEN coalesce(${serverRequests.decidedAt}, unixepoch()) ELSE unixepoch() END`,
        updatedAt: sql`(unixepoch())`
      }
    })
  await startWatch(env, userId, circleId)
}

/** They are out of every campaign of the circle: an invite they never used stops working. */
async function dropInvite(env: Env, userId: PersonId, circleId: string): Promise<void> {
  const request = await requestOf(env, userId, circleId)
  if (!request || request.joinedAt !== null || !request.inviteCode) return
  if (inviteStillWorks(request)) {
    const code = request.inviteCode
    try {
      await throughGovernor(env, await requireGuildId(env, circleId), () => revokeInvite(env, code))
    } catch (error) {
      // Used or gone already is as good; anything else is for whoever reads the funnel.
      if (asDiscordFailure(error)?.status !== 404)
        await track(env, 'door.invite-revoke-failed', {
          userId,
          target: circleTarget(circleId),
          detail: `Revoke discord.gg/${code} in Discord, or give the bot Manage Channels. ${String(error).slice(0, 120)}`
        })
    }
  }
  await db(env)
    .update(schema.serverRequests)
    .set({ inviteCode: null, inviteExpiresAt: null, updatedAt: sql`(unixepoch())` })
    .where(thisRequest(userId, circleId))
}

/** Whoever runs the circle hears once a day that its players can't be invited, and why. */
async function tellNoInvites(env: Env, circleId: string, reason: string): Promise<void> {
  const circle = await circleById(env, circleId)
  try {
    await tellAdminOnce(env, {
      targetId: `alert:invites:${circleId}`,
      label: `no-invites:${new Date().toISOString().slice(0, 10)}`,
      circleId,
      payload: {
        content: `Kith.town couldn’t invite somebody who joined a campaign in **${escapeMarkdown(circle?.name ?? circleId)}** to its Discord server. ${reason}`,
        components: [],
        allowed_mentions: { parse: [], roles: [] }
      }
    })
  } catch (error) {
    console.error('telling that invites fail', circleId, error)
  }
}

/** In the server at last: each campaign of the circle they are in gives them its role. */
async function markJoined(env: Env, request: Request): Promise<void> {
  const { userId, circleId } = request
  const places = await placesIn(env, { userId, circleId })
  const d = db(env)
  await d.batch([
    d
      .update(schema.serverRequests)
      .set({
        state: 'approved',
        decidedAt: request.decidedAt ?? now(),
        joinedAt: now(),
        updatedAt: sql`(unixepoch())`
      })
      .where(thisRequest(userId, circleId)),
    ...rearmStatements(
      d,
      [...new Set(places.map(place => place.campaignId))].map(id => roleJob(userId, id))
    )
  ])
  await track(env, 'door.joined', { userId, target: circleTarget(circleId) })
}

/**
 * Nothing tells Kith when somebody uses their invite: the Worker hears no gateway
 * events. So it looks, soon, every half hour for a day and then less often, until the invite runs out. Seeing
 * them arrive is what gives them their campaigns' roles (markJoined). Each look is
 * its own job, since a job that re-arms itself is marked done straight after.
 */
export const WATCH_JOB = 'server-request.watch'
const WATCH_STEPS = [120, 300, 900]
/** For the first day, often enough that a used invite doesn't stay in their Inbox for long. */
const WATCH_EVERY = 1_800
const WATCH_DAY = WATCH_STEPS.length + 48
const WATCH_LATER = 6 * 3_600

export function watchJob(userId: PersonId, circleId: string, step: number): ArmedJob {
  return {
    id: `${WATCH_JOB}:${serverKey(userId, circleId)}:${step}`,
    kind: WATCH_JOB,
    payload: { userId, circleId, step },
    runAt: now() + (WATCH_STEPS[step] ?? (step < WATCH_DAY ? WATCH_EVERY : WATCH_LATER))
  }
}

/** Start watching from the first step, ending any watch already running. */
export async function startWatch(env: Env, userId: PersonId, circleId: string): Promise<void> {
  const d = db(env)
  await d.batch([
    d.delete(schema.jobs).where(
      and(
        eq(schema.jobs.kind, WATCH_JOB),
        eq(schema.jobs.state, 'pending'),
        // Not LIKE: D1 takes no pattern over 50 bytes, and an `account:` id makes one.
        sql`instr(${schema.jobs.id}, ${`${WATCH_JOB}:${serverKey(userId, circleId)}:`}) = 1`
      )
    ),
    rearmStatement(d, [watchJob(userId, circleId, 0)])
  ])
}

export async function watchForJoin(
  env: Env,
  userId: PersonId,
  circleId: string,
  step: number
): Promise<'joined' | 'waiting' | 'done'> {
  const request = await requestOf(env, userId, circleId)
  if (!request || request.state !== 'approved' || request.joinedAt !== null) return 'done'
  if (await inServer(env, userId, circleId)) {
    await markJoined(env, request)
    return 'joined'
  }
  // A fresh invite from the site moves the expiry on, and the watch with it.
  if (!inviteStillWorks(request)) return 'done'
  await rearm(db(env), [watchJob(userId, circleId, step + 1)])
  return 'waiting'
}

const inviteUrl = (code: string): string => `https://discord.gg/${code}`

async function mintInvite(
  env: Env,
  circleId: string
): Promise<{ code: string; expiresAt: number } | { reason: string }> {
  const channelId =
    (await getSetting<string>(env, SETTING_KEYS.inviteChannelId, circleId)) ??
    (await schedulingChannel(env, false, circleId))
  if (!channelId)
    return {
      reason: 'Kith.town has no channel to make an invite on. Set the invite channel in Settings.'
    }
  const guildId = await requireGuildId(env, circleId)
  try {
    const invite = await throughGovernor(env, guildId, () =>
      createInvite(env, channelId, INVITE_SECONDS)
    )
    const expiresAt = invite.expires_at
      ? Math.floor(Date.parse(invite.expires_at) / 1000)
      : now() + INVITE_SECONDS
    return { code: invite.code, expiresAt }
  } catch (error) {
    if (asDiscordFailure(error)?.status === 404)
      return {
        reason: 'The channel it makes invites on is gone. Pick another invite channel in Settings.'
      }
    if (isMissingPermission(error) || asDiscordFailure(error)?.status === 403)
      return {
        reason: 'The Kith.town bot can’t make invites on that channel. Give it Create Invite there.'
      }
    throw error
  }
}

/**
 * What the site tells somebody about a circle's server. Only somebody invited and
 * not yet seen in it costs a Discord call, and only they get an invite: a fresh one
 * if theirs ran out while they are still in one of its campaigns.
 */
export interface ServerStatus {
  server: 'member' | 'approved'
  invite: string | null
}

export async function serverStatusFor(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<ServerStatus> {
  const none = { server: 'member', invite: null } as const
  const request = await requestOf(env, userId, circleId)
  if (!request || request.joinedAt !== null || request.state !== 'approved') return none
  // The server may be gone, or their Discord: nothing to be invited to, or with.
  if (!(await getSetting<string>(env, SETTING_KEYS.guildId, circleId))) return none
  if ((await discordOf(env, userId)) === null) return none
  try {
    // They may have joined another way.
    if (await inServer(env, userId, circleId)) {
      await markJoined(env, request)
      return none
    }
  } catch (error) {
    // Discord being slow is no reason to hide the invite they already have.
    console.warn('server membership check failed', error)
  }
  if (inviteStillWorks(request) && request.inviteCode)
    return { server: 'approved', invite: inviteUrl(request.inviteCode) }
  if ((await placesIn(env, { circleId, userId })).length === 0) return none
  try {
    const invite = await mintInvite(env, circleId)
    if ('reason' in invite) return { server: 'approved', invite: null }
    await keepInvite(env, userId, circleId, invite)
    return { server: 'approved', invite: inviteUrl(invite.code) }
  } catch (error) {
    console.warn('could not make a fresh invite', error)
    return { server: 'approved', invite: null }
  }
}

/** Their invites that still work, for the Inbox, which every page reads: as last known (`watchForJoin`), with no call to Discord. */
export async function waitingInvites(env: Env, userId: PersonId) {
  const { circles, serverRequests } = schema
  const rows = await db(env)
    .select({
      circleId: circles.id,
      circle: circles.name,
      at: serverRequests.decidedAt,
      code: serverRequests.inviteCode
    })
    .from(serverRequests)
    .innerJoin(circles, eq(circles.id, serverRequests.circleId))
    .where(
      and(
        eq(serverRequests.userId, userId),
        eq(serverRequests.state, 'approved'),
        isNull(serverRequests.joinedAt),
        sql`${serverRequests.inviteCode} IS NOT NULL`,
        sql`${serverRequests.inviteExpiresAt} > ${now()}`
      )
    )
    .all()
  return rows.map(({ code, ...row }) => ({ ...row, url: inviteUrl(code!) }))
}
