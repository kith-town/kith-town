import { memberOf, openDmTo } from '../discord/to-person.ts'
import { discordOf } from '../db/users.ts'
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_KEYS, getSetting, requireGuildId } from '../db/settings.ts'
import { throughGovernor } from '../discord/governor.ts'
import { encodeCustomId } from '../discord/custom-id.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { ButtonStyle, ComponentType } from '../discord/types.ts'
import {
  asDiscordFailure,
  createInvite,
  isMissingPermission,
  isClosedDm,
  isUnknownMember,
  postMessage,
  revokeInvite
} from '../discord/rest.ts'
import { gmOf } from '../campaigns/roster.ts'
import { adminUser } from '../discord/admin-dm.ts'
import { claim, record, recordFailure, release } from '../projection/publications.ts'
import { leaveForming } from '../campaigns/forming-signup.ts'
import { schedulingChannel } from '../projection/staging.ts'
import { FIRST_CIRCLE_ID, circleOf } from '../circles/index.ts'
import { rearm, rearmStatement, type ArmedJob } from '../jobs/arm.ts'
import type { MessagePayload } from '../attendance/render.ts'
import { personFrom, type Person } from './people.ts'
import { roleJob } from './game-role.ts'
import { circleTarget, track } from '../obs/funnel.ts'
import { canAct } from './visibility.ts'
import { doorKey } from './door-key.ts'
import { type PersonId, mention } from '../people.ts'

/**
 * The door: somebody signing up from the site who is not in the Kith Discord
 * server yet.
 *
 * Jrvs, 2026-12-09: the door is open. Signing up lets somebody straight in:
 * Kith makes their invite there and then, shows it on the site, and gives the
 * game's role when they arrive. Whoever runs the game hears about it by DM and
 * can still say "Not this time". Only when Kith can't make an invite does the
 * old ask stand in: their signup holds their place, provisional while their
 * request is `pending`, until an organiser answers in the console or on the
 * post:
 *
 * - **Let them in** mints a single-use invite with the bot token and shows it
 *   to them on the site. Kith's OAuth scope is `identify`, so it holds no token
 *   that could add somebody to the server, and it never asks for one.
 * - **Not this time** gives their places back, the same way they could have.
 *
 * Membership itself is always read from Discord with the bot token, never
 * stored as a fact Kith decided.
 */
export type Standing = 'member' | 'pending' | 'approved' | 'declined'

const thisRequest = (userId: PersonId, circleId: string) =>
  and(eq(schema.serverRequests.userId, userId), eq(schema.serverRequests.circleId, circleId))

export const ASK_JOB = 'server-request.ask'
/** How long an invite works for. A new one is made on the site if it runs out. */
export const INVITE_SECONDS = 7 * 86_400

type Request = typeof schema.serverRequests.$inferSelect

export function requestOf(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<Request | undefined> {
  return db(env).select().from(schema.serverRequests).where(thisRequest(userId, circleId)).get()
}

/** Asked as the bot, in the circle's server. Throws when Discord can't answer, which is not a "no". */
export async function inServer(env: Env, userId: PersonId, circleId: string): Promise<boolean> {
  const guildId = await requireGuildId(env, circleId)
  try {
    await throughGovernor(env, guildId, () => memberOf(env, guildId, userId))
    return true
  } catch (error) {
    if (isUnknownMember(error)) return false
    throw error
  }
}

/**
 * Where somebody stands at the moment they sign up. Somebody in the server is
 * a member whatever their request said, and the request is closed as joined;
 * somebody who isn't, and has never asked, is asked for now.
 */
export async function atTheDoor(env: Env, userId: PersonId, circleId: string): Promise<Standing> {
  // A circle with no server has no door: nothing to be let into. Nor has
  // somebody without Discord: they play at the table through Kith.town. A
  // "Not this time" still stands for them.
  if ((await discordOf(env, userId)) === null)
    return (await requestOf(env, userId, circleId))?.state === 'declined' ? 'declined' : 'member'
  if (!(await getSetting<string>(env, SETTING_KEYS.guildId, circleId))) return 'member'
  const request = await requestOf(env, userId, circleId)
  if (await inServer(env, userId, circleId)) {
    // In the server is in, however they got there. A "Not this time" stands as
    // the record of what was decided, so it isn't turned into a let-in here.
    if (request && request.joinedAt === null && request.state !== 'declined')
      await markJoined(env, request)
    return 'member'
  }
  if (request && request.state !== 'pending') {
    // Let in by Kith and not arrived yet: each new signup may have a new GM to
    // tell. postAsk tells each decider once, so arming again is safe.
    if (request.state === 'approved' && request.decidedBy === null)
      await armAsk(env, userId, circleId)
    return request.state
  }

  if (!request)
    await db(env).insert(schema.serverRequests).values({ userId, circleId }).onConflictDoNothing()

  // The open door: let them in now, Kith deciding (decidedBy null).
  let standing: Standing = 'pending'
  try {
    const decision = await letIn(env, userId, circleId, null)
    if (decision.outcome === 'let-in' || decision.outcome === 'unchanged') standing = 'approved'
    else
      await track(env, 'door.asked', {
        userId,
        target: circleTarget(circleId),
        detail: 'reason' in decision ? decision.reason : decision.outcome
      })
  } catch (error) {
    await track(env, 'door.asked', {
      userId,
      target: circleTarget(circleId),
      detail: `could not make an invite: ${String(error).slice(0, 160)}`
    })
  }

  // Armed on every signup until the post is out: the job skips anybody with
  // nothing signed up, so the signup that does land is the one that posts it.
  // Let in, it tells whoever runs the game; still waiting, it asks them.
  if (standing === 'approved' || !request?.discordMessageId) await armAsk(env, userId, circleId)
  return standing
}

function armAsk(env: Env, userId: PersonId, circleId: string) {
  return rearm(db(env), [
    {
      id: `${ASK_JOB}:${doorKey(userId, circleId)}`,
      kind: ASK_JOB,
      payload: { userId, circleId },
      runAt: Math.floor(Date.now() / 1000)
    }
  ])
}

/**
 * Discord couldn't say whether they're in the server, so the signup went
 * ahead without asking. This job asks again later, and opens a request if
 * they turn out not to be.
 */
export const CHECK_JOB = 'server-request.check'

export async function checkLater(env: Env, userId: PersonId, circleId: string): Promise<void> {
  await rearm(db(env), [
    {
      id: `${CHECK_JOB}:${doorKey(userId, circleId)}`,
      kind: CHECK_JOB,
      payload: { userId, circleId },
      runAt: Math.floor(Date.now() / 1000) + 60
    }
  ])
}

/** A signup is provisional while its person waits to be let into its circle's server. */
export async function isProvisional(
  env: Env,
  userId: PersonId | undefined,
  circleId: string
): Promise<boolean> {
  // Somebody without Discord is never waiting on a server (`atTheDoor`).
  if (!userId || (await discordOf(env, userId)) === null) return false
  return (await requestOf(env, userId, circleId))?.state === 'pending'
}

async function markJoined(env: Env, request: Request): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  // In the server at last: each game they signed up for gives them its role.
  const campaigns = (await signupsOf(env, request.userId, request.circleId)).filter(
    signup => signup.kind === 'campaign'
  )
  await rearm(
    db(env),
    campaigns.map(signup => roleJob(request.userId, signup.id))
  )
  await db(env)
    .update(schema.serverRequests)
    .set({
      // Being in the server is the answer, however they got there.
      state: 'approved',
      decidedAt: request.decidedAt ?? now,
      joinedAt: now,
      updatedAt: sql`(unixepoch())`
    })
    .where(thisRequest(request.userId, request.circleId))
  await track(env, 'door.joined', {
    userId: request.userId,
    target: circleTarget(request.circleId)
  })
}

/**
 * Somebody let in has an invite, and nothing tells Kith when they use it: the
 * Worker hears no gateway events. So it looks, soon and then less often, until
 * their invite runs out. Seeing them arrive is what gives them their games'
 * roles (markJoined). Each look is its own job, since a job that re-arms itself
 * is marked done straight after.
 */
export const WATCH_JOB = 'server-request.watch'
const WATCH_STEPS = [120, 300, 900, 3_600, 3 * 3_600]
const WATCH_EVERY = 6 * 3_600

export function watchJob(
  userId: PersonId,
  circleId: string,
  step: number,
  now = Math.floor(Date.now() / 1000)
): ArmedJob {
  return {
    id: `${WATCH_JOB}:${doorKey(userId, circleId)}:${step}`,
    kind: WATCH_JOB,
    payload: { userId, circleId, step },
    runAt: now + (WATCH_STEPS[step] ?? WATCH_EVERY)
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
        sql`instr(${schema.jobs.id}, ${`${WATCH_JOB}:${doorKey(userId, circleId)}:`}) = 1`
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
  const now = Math.floor(Date.now() / 1000)
  // A fresh invite from the site moves the expiry on, and the watch with it.
  if ((request.inviteExpiresAt ?? 0) <= now) return 'done'
  await rearm(db(env), [watchJob(userId, circleId, step + 1, now)])
  return 'waiting'
}

export type Decision =
  | { outcome: 'let-in'; inviteUrl: string }
  /** `kept` is any place a table that has stopped moving would not give back. */
  | { outcome: 'turned-away'; kept: HeldSignup[] }
  | { outcome: 'unchanged'; inviteUrl: string | null }
  | { outcome: 'already-joined' }
  | { outcome: 'no-such-request' }
  | { outcome: 'no-invite'; reason: string }

export function inviteUrl(code: string): string {
  return `https://discord.gg/${code}`
}

/**
 * Let them in: an invite, then the row. The invite comes first so a refusal
 * from Discord leaves them waiting rather than approved with no way in.
 */
/** `deciderId` null is Kith itself, letting somebody in as they sign up. */
export async function letIn(
  env: Env,
  userId: PersonId,
  circleId: string,
  deciderId: PersonId | null
): Promise<Decision> {
  const request = await requestOf(env, userId, circleId)
  if (!request) return { outcome: 'no-such-request' }
  if (request.joinedAt !== null) return { outcome: 'already-joined' }
  const now = Math.floor(Date.now() / 1000)
  if (request.state === 'approved' && request.inviteCode && (request.inviteExpiresAt ?? 0) > now) {
    return { outcome: 'unchanged', inviteUrl: inviteUrl(request.inviteCode) }
  }

  const invite = await mintInvite(env, circleId)
  if ('reason' in invite) return { outcome: 'no-invite', reason: invite.reason }

  const d = db(env)
  await d.batch([
    d
      .update(schema.serverRequests)
      .set({
        state: 'approved',
        inviteCode: invite.code,
        inviteExpiresAt: invite.expiresAt,
        decidedBy: deciderId,
        decidedAt: now,
        updatedAt: sql`(unixepoch())`
      })
      .where(thisRequest(userId, circleId)),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: deciderId,
      action: 'server.let-in',
      targetType: 'user',
      targetId: userId,
      detail: { before: request.state, after: 'approved', circleId }
    })
  ])
  await startWatch(env, userId, circleId)
  await track(env, 'door.let-in', {
    userId,
    target: circleTarget(circleId),
    detail: deciderId ? 'by a GM' : 'by Kith.town, as they signed up'
  })
  return { outcome: 'let-in', inviteUrl: inviteUrl(invite.code) }
}

/** Not this time: the row says so, and every place they held is given back. */
export async function turnAway(
  env: Env,
  userId: PersonId,
  circleId: string,
  deciderId: PersonId
): Promise<Decision> {
  const request = await requestOf(env, userId, circleId)
  if (!request) return { outcome: 'no-such-request' }
  if (request.joinedAt !== null) return { outcome: 'already-joined' }

  // Places first, so a failure partway leaves them waiting and a second click
  // finishes the job, rather than declined with places still held.
  const kept = await giveBackPlaces(env, userId, circleId)
  if (request.state === 'declined') return { outcome: 'turned-away', kept }

  // Let in already (by Kith, as they signed up): the invite they were shown
  // must stop working, or "Not this time" would mean nothing.
  if (request.inviteCode && (request.inviteExpiresAt ?? 0) > Math.floor(Date.now() / 1000)) {
    const code = request.inviteCode
    try {
      await throughGovernor(env, await requireGuildId(env, circleId), () => revokeInvite(env, code))
      console.log(JSON.stringify({ funnel: 'door.invite-revoked', userId }))
    } catch (error) {
      await track(env, 'door.invite-revoke-failed', {
        userId,
        target: circleTarget(circleId),
        detail: `Revoke discord.gg/${code} in Discord, or give the bot Manage Server. ${String(error).slice(0, 120)}`
      })
    }
  }

  const d = db(env)
  await d.batch([
    d
      .update(schema.serverRequests)
      .set({
        state: 'declined',
        inviteCode: null,
        inviteExpiresAt: null,
        decidedBy: deciderId,
        decidedAt: Math.floor(Date.now() / 1000),
        updatedAt: sql`(unixepoch())`
      })
      .where(thisRequest(userId, circleId)),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: deciderId,
      action: 'server.turn-away',
      targetType: 'user',
      targetId: userId,
      detail: { before: request.state, after: 'declined', circleId }
    })
  ])
  await track(env, 'door.turned-away', { userId, target: circleTarget(circleId) })
  return { outcome: 'turned-away', kept }
}

/**
 * The same withdrawals they could have made themselves, so a freed seat lets
 * the waitlist in exactly as it would have.
 */
async function giveBackPlaces(env: Env, userId: PersonId, circleId: string): Promise<HeldSignup[]> {
  const held = await signupsOf(env, userId, circleId)
  if (held.length === 0) return []
  for (const signup of held) await leaveForming(env, signup.id, userId)
  // A started campaign refuses a withdrawal, as it would refuse theirs. Say
  // which, rather than claim they were all given back. Named for whoever
  // answered by `namedFor`, where an answer shows them (the dashboard): the
  // Discord button shows none, and must not spend its three seconds asking.
  return signupsOf(env, userId, circleId)
}

/**
 * Tables somebody holds a place at, as whoever answers their door may see them: by name
 * where the table is public and not a test, or theirs to run (`canAct`);
 * any other is only counted, so a hidden or test table, or another circle's,
 * is never named to them.
 */
export async function namedFor(
  env: Env,
  deciderId: PersonId,
  kept: HeldSignup[],
  runsCircle?: (circleId: string) => Promise<boolean>
): Promise<string[]> {
  if (kept.length === 0) return []
  const rows = await db(env)
    .select({
      id: schema.campaigns.id,
      circleId: schema.campaigns.circleId,
      staging: schema.campaigns.staging,
      visibility: schema.campaigns.visibility
    })
    .from(schema.campaigns)
    .where(
      inArray(
        schema.campaigns.id,
        kept.map(k => k.id)
      )
    )
    .all()
  const byId = new Map(rows.map(row => [row.id, row]))
  // Whether they run each circle is asked once per circle (once per page, when
  // the caller passes its own `runsCircle`), Discord's role
  // included; a table's own GMs are then `canAct` from Kith's rows alone (no
  // roles passed, so no second Discord call). Discord failing reads as "can't
  // see": the table is counted, not named, and the answer still goes through.
  const asked = new Map<string, Promise<boolean>>()
  const runs =
    runsCircle ??
    ((circleId: string) => {
      const known = asked.get(circleId)
      if (known) return known
      const answer = canAct(env, deciderId, { circleId }).catch(() => false)
      asked.set(circleId, answer)
      return answer
    })
  const named: string[] = []
  let hidden = 0
  for (const signup of kept) {
    const row = byId.get(signup.id)
    const open = row !== undefined && row.staging === 0 && row.visibility === 'public'
    const may =
      !open && row
        ? (await runs(circleOf(row))) ||
          (await canAct(env, deciderId, {
            circleId: circleOf(row),
            campaignId: row.id
          }).catch(() => false))
        : false
    if (open || may) named.push(signup.name)
    else hidden++
  }
  if (hidden > 0) named.push(hidden === 1 ? 'one other campaign' : `${hidden} other campaigns`)
  return named
}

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
      : Math.floor(Date.now() / 1000) + INVITE_SECONDS
    return { code: invite.code, expiresAt }
  } catch (error) {
    if (isMissingPermission(error) || asDiscordFailure(error)?.status === 403) {
      return {
        reason:
          'The Kith.town bot can’t make invites on that channel. Give it Create Invite there and try again.'
      }
    }
    throw error
  }
}

/**
 * What the site tells the person about the server. Only somebody approved and
 * not yet seen in the server costs a Discord call, and only they get an
 * invite: a fresh one if theirs ran out.
 */
export interface ServerStatus {
  server: Standing
  invite: string | null
}

export async function serverStatusFor(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<ServerStatus> {
  const request = await requestOf(env, userId, circleId)
  if (!request || request.joinedAt !== null) return { server: 'member', invite: null }
  if (request.state === 'declined') return { server: 'declined', invite: null }

  // Somebody may have joined another way, waiting or not.
  try {
    if (await inServer(env, userId, circleId)) {
      await markJoined(env, request)
      return { server: 'member', invite: null }
    }
  } catch (error) {
    // Discord being slow is no reason to hide the invite they already have.
    console.warn('server membership check failed', error)
  }
  // Waiting since before the door opened: their next signup click lets them in.
  if (request.state === 'pending') return { server: 'pending', invite: null }

  const now = Math.floor(Date.now() / 1000)
  if (request.inviteCode && (request.inviteExpiresAt ?? 0) > now) {
    return { server: 'approved', invite: inviteUrl(request.inviteCode) }
  }
  try {
    const invite = await mintInvite(env, circleId)
    if ('reason' in invite) return { server: 'approved', invite: null }
    await db(env)
      .update(schema.serverRequests)
      .set({
        inviteCode: invite.code,
        inviteExpiresAt: invite.expiresAt,
        updatedAt: sql`(unixepoch())`
      })
      .where(thisRequest(userId, circleId))
    await startWatch(env, userId, circleId)
    return { server: 'approved', invite: inviteUrl(invite.code) }
  } catch (error) {
    console.warn('could not make a fresh invite', error)
    return { server: 'approved', invite: null }
  }
}

export interface HeldSignup {
  kind: 'campaign'
  id: string
  name: string
  state: 'in' | 'waitlisted' | 'interested'
}

/** What somebody has signed up for in a circle, live, named the way the site names it. */
export async function signupsOf(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<HeldSignup[]> {
  const d = db(env)
  const rows = await d
    .select({
      targetType: schema.signups.targetType,
      targetId: schema.signups.targetId,
      state: schema.signups.state,
      campaignName: schema.campaigns.name
    })
    .from(schema.signups)
    .innerJoin(
      schema.campaigns,
      and(
        eq(schema.signups.targetType, 'campaign_forming'),
        eq(schema.signups.targetId, schema.campaigns.id)
      )
    )
    .where(
      and(
        eq(schema.signups.userId, userId),
        ne(schema.signups.state, 'out'),
        // A campaign with no circle is the first circle's (`circleOf`).
        sql`coalesce(${schema.campaigns.circleId}, ${FIRST_CIRCLE_ID}) = ${circleId}`
      )
    )
    .orderBy(schema.signups.createdAt)
    .all()
  return rows.map(row => ({
    kind: 'campaign',
    id: row.targetId,
    name: row.campaignName,
    state: row.state as HeldSignup['state']
  }))
}

export interface DoorRow {
  person: Person
  state: Exclude<Standing, 'member'>
  askedAt: number
  decidedAt: number | null
  /** Shown while approved and not yet in the server, so it can be passed on by hand. */
  invite: string | null
  signups: HeldSignup[]
}

/** A circle's door: everybody who has asked into its server and isn't in it yet. */
export async function doorRows(env: Env, circleId: string): Promise<DoorRow[]> {
  const rows = await db(env)
    .select({ request: schema.serverRequests, user: schema.users })
    .from(schema.serverRequests)
    .innerJoin(schema.users, eq(schema.serverRequests.userId, schema.users.id))
    .where(
      and(isNull(schema.serverRequests.joinedAt), eq(schema.serverRequests.circleId, circleId))
    )
    .orderBy(desc(schema.serverRequests.createdAt))
    .all()
  const now = Math.floor(Date.now() / 1000)
  const out: DoorRow[] = []
  for (const { request, user } of rows) {
    out.push({
      person: personFrom(user),
      state: request.state,
      askedAt: request.createdAt,
      decidedAt: request.decidedAt,
      invite:
        request.state === 'approved' && request.inviteCode && (request.inviteExpiresAt ?? 0) > now
          ? inviteUrl(request.inviteCode)
          : null,
      signups: await signupsOf(env, request.userId, circleId)
    })
  }
  return out
}

/** Which of these people are waiting at a circle's door, in one read. */
export async function waitingAmong(
  env: Env,
  userIds: PersonId[],
  circleId: string
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set()
  const rows = await db(env)
    .select({ userId: schema.serverRequests.userId })
    .from(schema.serverRequests)
    .where(
      and(
        inArray(schema.serverRequests.userId, userIds),
        eq(schema.serverRequests.circleId, circleId),
        eq(schema.serverRequests.state, 'pending')
      )
    )
    .all()
  return new Set(rows.map(row => row.userId))
}

const STATE_WORDS: Record<HeldSignup['state'], string> = {
  in: 'In',
  waitlisted: 'In, on the waitlist',
  interested: 'Interested'
}

/** A person's name as Kith knows it, for a post that can't mention them. */
async function nameOf(env: Env, person: PersonId): Promise<string | undefined> {
  const row = await db(env)
    .select({ globalName: schema.users.globalName, username: schema.users.username })
    .from(schema.users)
    .where(eq(schema.users.id, person))
    .get()
  return (row?.globalName ?? row?.username ?? undefined) || undefined
}

/**
 * The approvals post, rendered from D1. The same render answers the buttons,
 * so a click rewrites the post into what was decided and takes the buttons off.
 */
export async function askPayload(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<MessagePayload | undefined> {
  const request = await requestOf(env, userId, circleId)
  const user = await db(env).select().from(schema.users).where(eq(schema.users.id, userId)).get()
  if (!request || !user) return undefined

  const name = escapeMarkdown(user.globalName ?? user.username ?? userId)
  const handle = user.username ? ` (@${escapeMarkdown(user.username)})` : ''
  const signups = await signupsOf(env, userId, circleId)
  const lines = [`**${name}**${handle} signed up on Kith.town and isn’t in the server yet.`]
  if (signups.length > 0) {
    lines.push('', ...signups.map(s => `- ${escapeMarkdown(s.name)}: ${STATE_WORDS[s.state]}`))
  }

  const decider = request.decidedBy
    ? mention(await discordOf(env, request.decidedBy), await nameOf(env, request.decidedBy))
    : 'Kith.town'
  const components: Record<string, unknown>[] = []
  if (request.joinedAt !== null) {
    lines.push('', 'They’re in the server now.')
  } else if (request.state === 'pending') {
    lines.push('', 'Their places are held until you decide.')
    components.push({
      type: ComponentType.ACTION_ROW,
      components: [
        {
          type: ComponentType.BUTTON,
          style: ButtonStyle.SUCCESS,
          label: 'Let them in',
          custom_id: encodeCustomId({
            action: 'door',
            arg: 'in',
            target: doorKey(userId, circleId)
          })
        },
        {
          type: ComponentType.BUTTON,
          style: ButtonStyle.DANGER,
          label: 'Not this time',
          custom_id: encodeCustomId({
            action: 'door',
            arg: 'no',
            target: doorKey(userId, circleId)
          })
        }
      ]
    })
  } else if (request.state === 'approved' && request.decidedBy === null) {
    lines.push(
      '',
      'Kith.town let them straight in and showed them an invite. They get the game’s role when they join.'
    )
    components.push({
      type: ComponentType.ACTION_ROW,
      components: [
        {
          type: ComponentType.BUTTON,
          style: ButtonStyle.DANGER,
          label: 'Not this time',
          custom_id: encodeCustomId({
            action: 'door',
            arg: 'no',
            target: doorKey(userId, circleId)
          })
        }
      ]
    })
  } else if (request.state === 'approved') {
    const invite = request.inviteCode ? ` Their invite: ${inviteUrl(request.inviteCode)}` : ''
    lines.push(
      '',
      `Let in by ${decider}. Kith.town shows them the invite when they next visit.${invite}`
    )
  } else if (signups.length > 0) {
    lines.push(
      '',
      `Not this time, said ${decider}. The places above have stopped taking changes, so they’re still on them. Everything else was given back.`
    )
  } else {
    lines.push('', `Not this time, said ${decider}. Their places were given back.`)
  }

  return {
    content: lines.join('\n'),
    components,
    allowed_mentions: { parse: [], roles: [] }
  }
}

/**
 * Who answers for this person: the GM of each campaign they signed up for.
 * Jrvs, 2026-11-24: admin asks such as letting
 * somebody into the server go to the GM by DM, and the bot DMs nobody else.
 */
export async function decidersFor(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<PersonId[]> {
  const signups = await signupsOf(env, userId, circleId)
  const ids = new Set<PersonId>()
  for (const signup of signups) {
    const gm = await gmOf(env, signup.id)
    if (gm) ids.add(gm)
  }
  // Kith's admin, when Settings names one, hears about everybody waiting,
  // whoever runs what they signed up for (Jrvs, 2026-12-09: "kith.town needs
  // to alert me if someone is waiting, via DM").
  const admin = await adminUser(env, circleId)
  if (admin) ids.add(admin)
  ids.delete(userId)
  return [...ids]
}

/**
 * DM the ask to each decider, once each. Returns the first message id that
 * went out, or undefined when nobody could be reached by DM (no GM, or their
 * DMs are closed to the bot), in which case the approvals channel is asked.
 */
async function askByDm(
  env: Env,
  guildId: string,
  userId: PersonId,
  circleId: string,
  payload: MessagePayload
): Promise<string | undefined> {
  let first: string | undefined
  for (const decider of await decidersFor(env, userId, circleId)) {
    const ref = {
      surface: 'discord',
      kind: 'message',
      targetId: `server-request:${doorKey(userId, circleId)}`,
      label: `ask:dm:${decider}`
    } as const
    const { mine, publication } = await claim(env, ref)
    if (!mine) {
      first ??= publication.remoteId ?? undefined
      continue
    }
    try {
      const id = await throughGovernor(env, guildId, async () => {
        const dm = await openDmTo(env, decider)
        return (await postMessage(env, dm.id, payload)).id
      })
      await record(env, ref, id)
      first ??= id
    } catch (error) {
      // Closed DMs are an answer, not a blip: forget this one and let the
      // channel ask stand in. Anything else lets go so the retry can try again.
      await release(env, ref)
      if (!isClosedDm(error)) throw error
    }
  }
  return first
}

/**
 * The job: post the ask once. Somebody let in or turned away from the console
 * before it ran needs no post.
 */
export async function postAsk(env: Env, userId: PersonId, circleId: string): Promise<void> {
  const request = await requestOf(env, userId, circleId)
  if (!request || request.joinedAt !== null) return
  // Waiting, they're asked about. Let in by Kith, whoever runs the game is told.
  // Let in or turned away by a person already, there's nothing to say.
  const kithLetIn = request.state === 'approved' && request.decidedBy === null
  if (request.state !== 'pending' && !kithLetIn) return
  // A signup that didn't land (the table closed mid-click) leaves nothing to ask about.
  if ((await signupsOf(env, userId, circleId)).length === 0) return
  const payload = await askPayload(env, userId, circleId)
  if (!payload) return
  const guildId = await requireGuildId(env, circleId)

  // The GM, by DM, first. The approvals channel only when no GM can be reached.
  const dmId = await askByDm(env, guildId, userId, circleId, payload)
  if (dmId) {
    await db(env)
      .update(schema.serverRequests)
      .set({ discordMessageId: dmId, updatedAt: sql`(unixepoch())` })
      .where(thisRequest(userId, circleId))
    return
  }

  const channelId =
    (await getSetting<string>(env, SETTING_KEYS.approvalsChannelId, circleId)) ??
    (await getSetting<string>(env, SETTING_KEYS.stagingChannelId, circleId))
  if (!channelId) throw new Error('no approvals channel or Staging channel is set')
  const ref = {
    surface: 'discord',
    kind: 'message',
    targetId: `server-request:${doorKey(userId, circleId)}`,
    label: 'ask'
  } as const
  const { mine } = await claim(env, ref, channelId)
  if (!mine) return

  let messageId: string
  try {
    messageId = (await throughGovernor(env, guildId, () => postMessage(env, channelId, payload))).id
  } catch (error) {
    const failure = asDiscordFailure(error)
    if (failure && failure.status >= 400 && failure.status < 500) await release(env, ref)
    else await recordFailure(env, ref, String(error))
    throw error
  }
  await record(env, ref, messageId)
  await db(env)
    .update(schema.serverRequests)
    .set({ discordMessageId: messageId, updatedAt: sql`(unixepoch())` })
    .where(thisRequest(userId, circleId))
}
