import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { signedUpTo } from './claims.ts'
import { campaignZone } from './clock.ts'
import { nextEvening } from './recurrence.ts'
import { joinForming, leaveForming } from './forming-signup.ts'
import { asksForSeat, seatedOnSites } from './seat-asks.ts'
import { joinedAnyway } from './joined-anyway.ts'
import { byThemselves, lastSeatChange } from './seat-record.ts'
import { placeJob } from '../jobs/place.ts'
import { roleJob } from '../hub/game-role.ts'
import { rearm, rearmStatement } from '../jobs/arm.ts'
import { campaignTarget, track } from '../obs/funnel.ts'
import { circleIsStaging } from '../projection/staging.ts'
import { circleOf } from '../circles/index.ts'
import { cmsGame } from '../cms/content.ts'
import { campaignWordsOf } from '../cms/game-words.ts'
import type { PersonId } from '../people.ts'
import type { Site } from '../sites.ts'

/**
 * A table's invite link: `kith.town/invite/<code>`. Whoever runs the table
 * copies it from its Party tab; whoever opens it, signed in,
 * takes a player's seat, with no one to approve them, as a link shared by
 * hand is that approval (on a forming table, a seat among its signups). One live code per table (`campaign_invites_live`),
 * minted on the first ask; a new one revokes the old, and nobody seated is
 * taken off.
 */

/** 16 random bytes, base64url: 22 characters nobody guesses. */
export function mintCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

/** What a code looks like, so a malformed one is refused before any read. */
export const INVITE_CODE = /^[A-Za-z0-9_-]{16,64}$/

/** The table's live invite code, minted on the first ask. */
export async function inviteOf(env: Env, campaignId: string, actor: PersonId): Promise<string> {
  const live = await liveCode(env, campaignId)
  if (live) return live
  const code = mintCode()
  const d = db(env)
  // Two asks at once: the unique index keeps one, and both read it back.
  const [inserted] = await d.batch([
    d.insert(schema.campaignInvites).values({ code, campaignId }).onConflictDoNothing().returning(),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'invite.mint',
      targetType: 'campaign',
      targetId: campaignId,
      detail: {}
    })
  ])
  if (inserted.length > 0) return code
  const kept = await liveCode(env, campaignId)
  if (!kept) throw new Error(`no invite kept for ${campaignId}`)
  return kept
}

/** A new invite code for the table: the old one stops working, and everybody seated stays. */
export async function resetInvite(env: Env, campaignId: string, actor: PersonId): Promise<string> {
  const code = mintCode()
  const d = db(env)
  await d.batch([
    d
      .update(schema.campaignInvites)
      .set({ revokedAt: Math.floor(Date.now() / 1000) })
      .where(
        and(
          eq(schema.campaignInvites.campaignId, campaignId),
          isNull(schema.campaignInvites.revokedAt)
        )
      ),
    d.insert(schema.campaignInvites).values({ code, campaignId }),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'invite.reset',
      targetType: 'campaign',
      targetId: campaignId,
      detail: {}
    })
  ])
  return code
}

async function liveCode(env: Env, campaignId: string): Promise<string | undefined> {
  const row = await db(env)
    .select({ code: schema.campaignInvites.code })
    .from(schema.campaignInvites)
    .where(
      and(
        eq(schema.campaignInvites.campaignId, campaignId),
        isNull(schema.campaignInvites.revokedAt)
      )
    )
    .get()
  return row?.code
}

/**
 * Whether a table may have an invite link: one Kith runs, and not a test (its
 * own flag or its circle's), since a test table is only its circle's GM's.
 */
export async function takesInvites(
  env: Env,
  campaign: { kind: string; staging: number; circleId: string | null }
): Promise<boolean> {
  if (campaign.kind !== 'run' || campaign.staging === 1) return false
  return !(await circleIsStaging(env, circleOf(campaign)))
}

/** What an invite opens onto, or why it opens onto nothing. */
export type InviteTarget =
  | {
      ok: true
      campaign: { id: string; name: string }
      gm: string | null
      state: string
      circleId: string
    }
  | { ok: false; why: Refusal }

/** Why an invite seats nobody: see `INVITE_REFUSALS`. */
export type Refusal = 'unknown' | 'revoked' | 'ended' | 'full' | 'removed' | 'left'

/** The table a code seats people at, as its page shows it before anybody joins. */
export async function inviteTarget(env: Env, code: string): Promise<InviteTarget> {
  if (!INVITE_CODE.test(code)) return { ok: false, why: 'unknown' }
  const d = db(env)
  const row = await d
    .select({
      revokedAt: schema.campaignInvites.revokedAt,
      id: schema.campaigns.id,
      name: schema.campaigns.name,
      state: schema.campaigns.state,
      kind: schema.campaigns.kind,
      staging: schema.campaigns.staging,
      circleId: schema.campaigns.circleId
    })
    .from(schema.campaignInvites)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.campaignInvites.campaignId))
    .where(and(eq(schema.campaignInvites.code, code), isNull(schema.campaigns.offAt)))
    .get()
  // To anybody holding its link, a test table, or one Kith doesn't run, isn't there.
  if (!row || !(await takesInvites(env, row))) return { ok: false, why: 'unknown' }
  if (row.revokedAt !== null) return { ok: false, why: 'revoked' }
  if (row.state === 'CONCLUDED') return { ok: false, why: 'ended' }
  const gm = await d
    .select({ username: schema.users.username, globalName: schema.users.globalName })
    .from(schema.campaignMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.campaignMembers.userId))
    .where(
      and(eq(schema.campaignMembers.campaignId, row.id), eq(schema.campaignMembers.role, 'gm'))
    )
    .orderBy(schema.campaignMembers.joinedAt)
    .get()
  return {
    ok: true,
    campaign: { id: row.id, name: row.name },
    gm: gm ? (gm.globalName ?? gm.username ?? null) : null,
    state: row.state,
    circleId: circleOf(row)
  }
}

/** What an invite's page says before anybody joins: never who plays, or where. */
export interface InviteFacts {
  /** What it plays, as its page or its circle's games name it. */
  game: string | null
  /** Its regular time, when it has one. */
  when: { startsAt: number; intervalWeeks: number } | null
  /** Null is no limit. */
  seatsLeft: number | null
  /** What pressing Join would do now. */
  joining: 'seat' | 'waitlist' | 'full'
  /** The reader's own place, when they have one. */
  mine: 'in' | 'waitlisted' | null
}

export async function inviteFacts(
  env: Env,
  campaignId: string,
  userId: PersonId | undefined
): Promise<InviteFacts | undefined> {
  const { campaigns, campaignMembers, games, signups } = schema
  const d = db(env)
  const row = await d
    .select({ campaign: campaigns, gameName: games.name })
    .from(campaigns)
    .leftJoin(games, eq(games.id, campaigns.gameId))
    .where(eq(campaigns.id, campaignId))
    .get()
  if (!row) return undefined
  const { campaign } = row
  const forming = campaign.state === 'FORMING'
  const [seats, claims] = await Promise.all([
    d
      .select({
        userId: campaignMembers.userId,
        role: campaignMembers.role,
        ghost: campaignMembers.ghost
      })
      .from(campaignMembers)
      .where(eq(campaignMembers.campaignId, campaignId))
      .all(),
    forming
      ? d
          .select({ userId: signups.userId, state: signups.state })
          .from(signups)
          .where(
            and(
              eq(signups.targetType, 'campaign_forming'),
              eq(signups.targetId, campaignId),
              inArray(signups.state, ['in', 'waitlisted'])
            )
          )
          .all()
      : []
  ])
  // While it forms, its signups hold seats too, as `joinForming` counts them; then only its players.
  const taken = signedUpTo(seats, claims).size
  const seatsLeft = campaign.capacity === null ? null : Math.max(0, campaign.capacity - taken)
  const claim = claims.find(one => one.userId === userId)
  const seated = userId !== undefined && seats.some(seat => seat.userId === userId)
  const words = await campaignWordsOf(env, await cmsGame(env, campaignId), campaign)
  // The next one, not the first: a reader's clocks may change on other days than the campaign's.
  const startsAt = nextEvening(campaign, await campaignZone(env, campaign))?.startsAt
  const { intervalWeeks } = campaign
  return {
    game: words.system ?? row.gameName,
    when: startsAt !== undefined && intervalWeeks ? { startsAt, intervalWeeks } : null,
    seatsLeft,
    joining: seatsLeft !== 0 ? 'seat' : forming ? 'waitlist' : 'full',
    mine: seated || claim?.state === 'in' ? 'in' : claim ? 'waitlisted' : null
  }
}

/**
 * What following an invite did: `seated` now (on a forming table, a seat
 * among its signups, taken onto the roster when it starts), `waitlisted`
 * behind a forming table's full seats, or `already` on it (as GM, player or
 * ghost; a forming table's signup), left as it was.
 */
export type Redeemed =
  | {
      ok: true
      campaignId: string
      outcome: 'seated' | 'waitlisted' | 'already'
    }
  | { ok: false; why: Refusal }

/**
 * Take `userId` onto the invite's table as a player. A forming table fills
 * through its signups, as its page's button does (`joinForming`, the same
 * funnel event and Discord role), so the seats and the waitlist stay one
 * queue; somebody only Interested there is moved to a seat or the queue. A
 * running one seats them on its roster, the last seat decided inside the
 * INSERT so two at once can't both take it.
 * Somebody already on it keeps their seat as it is: a GM stays GM, a ghost
 * stays a ghost. Somebody whoever runs the table took off (and hasn't put
 * back) doesn't put themselves back with a link; somebody who left may.
 * The link is whoever runs the table handing out a seat, so it needs no
 * approval and skips what the public listing asks (whether it is accepting
 * signups, who may see it); only they can share it, and a new one revokes it.
 * Being in the circle's Discord server is no part of it: a seat invites them
 * there (`settlePlace`), and the game's role is theirs once they arrive.
 */
export async function redeemInvite(env: Env, code: string, userId: PersonId): Promise<Redeemed> {
  const target = await inviteTarget(env, code)
  if (!target.ok) return target
  return joinAsPlayer(
    env,
    { campaignId: target.campaign.id, state: target.state },
    userId,
    // A table that moves on mid-join is asked again whether the link still opens.
    async () => {
      const again = await inviteTarget(env, code)
      return again.ok ? undefined : again.why
    }
  )
}

/**
 * Take `userId` onto a table as a player, as following its invite does (the
 * rules above), and as an ask to join does once it is let in (`answerAsk`). Also how a
 * linked game site's own invite seats its player on
 * the Kith table (the gateway's `PUT /campaigns/{id}/seat`): the site's
 * invite is its GM's say-so as Kith's link is.
 */
export async function joinAsPlayer(
  env: Env,
  table: { campaignId: string; state: string },
  userId: PersonId,
  ...rest: [stillOpen?: StillOpen, from?: From]
): Promise<Redeemed> {
  const joined = await takeSeat(env, table, userId, ...rest)
  // In it already: whatever they are still to be told of that stands.
  if (joined.ok && joined.outcome !== 'already')
    await joinedAnyway(
      env,
      table.campaignId,
      userId,
      joined.outcome === 'waitlisted' ? 'waitlisted' : 'in'
    )
  return joined
}

/** Asked again before a retry: why the way in no longer opens, if it doesn't. */
type StillOpen = () => Promise<Refusal | undefined>

/**
 * The game site that seats them, and whether they followed its invite just
 * now: a page opened there by somebody it still seats is no wish to be back.
 * Unset by a site that can't say yet, it is one if Kith still has to take them off it.
 */
type From = { site: Site; invited: boolean | undefined }

/** `joinAsPlayer`, leaving an ask of theirs to whoever is answering it. */
export async function takeSeat(
  env: Env,
  table: { campaignId: string; state: string },
  userId: PersonId,
  stillOpen: StillOpen = async () => undefined,
  from?: From
): Promise<Redeemed> {
  const target = table
  const campaignId = table.campaignId
  const d = db(env)
  const seat = await d
    .select({ role: schema.campaignMembers.role })
    .from(schema.campaignMembers)
    .where(
      and(
        eq(schema.campaignMembers.campaignId, campaignId),
        eq(schema.campaignMembers.userId, userId)
      )
    )
    .get()
  const asked = !from || from.invited === true
  // On it already, and asking again: a site they left since, unheard here, has them back.
  const already = async (): Promise<Extract<Redeemed, { ok: true }>> => {
    if (asked) await asksForSeat(d, campaignId, userId)
    return { ok: true, campaignId, outcome: 'already' }
  }
  if (seat) return already()
  // Taken off by somebody else stands, but for a site's own invite after its own GM did it.
  const last = await lastSeatChange(env, campaignId, userId)
  const takenOff = last?.action === 'member.remove'
  if (takenOff && !byThemselves(last, userId) && !(from && last.via === from.site))
    return { ok: false, why: 'removed' }
  const opened =
    from && (from.invited ?? !(await seatedOnSites(env, campaignId, userId, from.site))) === false
  if (takenOff && opened) return { ok: false, why: 'left' }
  const running = target.state !== 'FORMING'
  if (running && (await full(env, campaignId))) return { ok: false, why: 'full' }

  if (!running) {
    const claim = await d
      .select({ state: schema.signups.state })
      .from(schema.signups)
      .where(
        and(
          eq(schema.signups.targetType, 'campaign_forming'),
          eq(schema.signups.targetId, campaignId),
          eq(schema.signups.userId, userId)
        )
      )
      .get()
    // Interested holds no place: following an invite is asking for one.
    if (claim?.state === 'interested') await leaveForming(env, campaignId, userId)
    const outcome = await joinForming(env, campaignId, userId, 'seat', asked)
    if (outcome === 'unchanged') {
      const on = await already()
      return claim?.state === 'waitlisted' ? { ...on, outcome: 'waitlisted' } : on
    }
    // Started a moment ago: it seats people on its roster now, below.
    if (outcome === 'not-forming') {
      // It moved on a moment ago: read where to, and seat as that table does now.
      const now = await d
        .select({ state: schema.campaigns.state })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, campaignId))
        .get()
      if (!now) return { ok: false, why: 'unknown' }
      if (now.state === 'CONCLUDED') return { ok: false, why: 'ended' }
      if (now.state === 'FORMING') return { ok: false, why: 'unknown' }
      const closed = await stillOpen()
      if (closed) return { ok: false, why: closed }
      return takeSeat(env, { ...table, state: now.state }, userId, stillOpen, from)
    }
    if (outcome !== 'seated' && outcome !== 'waitlisted') return { ok: false, why: 'unknown' }
    await track(env, 'signup.made', {
      userId,
      target: campaignTarget(campaignId),
      detail: outcome
    })
    await rearm(d, [roleJob(userId, campaignId)])
    return { ok: true, campaignId, outcome }
  }

  // Armed first, so its other linked game sites hear of the seat whatever becomes of this request.
  await d.batch([
    rearmStatement(d, [placeJob(userId, campaignId, 'counted')]),
    ...(asked ? [asksForSeat(d, campaignId, userId)] : [])
  ])
  if (!(await takeRosterSeat(env, campaignId, userId, from ? 'site' : 'invite'))) {
    const raced = await d
      .select({ role: schema.campaignMembers.role })
      .from(schema.campaignMembers)
      .where(
        and(
          eq(schema.campaignMembers.campaignId, campaignId),
          eq(schema.campaignMembers.userId, userId)
        )
      )
      .get()
    return raced ? { ok: true, campaignId, outcome: 'already' } : { ok: false, why: 'full' }
  }
  await track(env, 'signup.made', { userId, target: campaignTarget(campaignId), detail: 'roster' })
  // The game's Discord role, as a signup gets it, so its channel is theirs to see.
  await rearm(d, [roleJob(userId, campaignId)])
  return { ok: true, campaignId, outcome: 'seated' }
}

/**
 * A player's seat on a running table's roster, decided by SQLite: none past
 * capacity, however many press at once, and none for somebody already on it.
 * With its audit row in one write, the row only when the seat was taken, and
 * the character they gave their signup.
 */
export async function takeRosterSeat(
  env: Env,
  campaignId: string,
  userId: PersonId,
  /** Whose invite it was, Kith's or the game site's: kept in the audit row (`src/site-gone.ts`). */
  via: 'invite' | 'site' = 'invite',
  /** Only while they are still signed up In: a place turned into a seat. */
  fromSignup = false
): Promise<boolean> {
  const after = { role: 'player', ...(fromSignup ? { fromSignup } : {}) }
  const detail = JSON.stringify({ userId, before: null, after, via })
  const [inserted] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO campaign_members (campaign_id, user_id, role, character_name,
         character_sheet_url, character_set_at, character_site)
       SELECT ?1, ?2, 'player', s.character_name, s.character_sheet_url, s.character_set_at,
         s.character_site
       FROM (SELECT 1) LEFT JOIN signups s ON s.target_type = 'campaign_forming'
         AND s.target_id = ?1 AND s.user_id = ?2 AND s.state <> 'out'
       WHERE ((SELECT capacity FROM campaigns WHERE id = ?1) IS NULL
          OR (SELECT count(*) FROM campaign_members
              WHERE campaign_id = ?1 AND role = 'player' AND ghost = 0)
             < (SELECT capacity FROM campaigns WHERE id = ?1))
         AND (?3 = 0 OR s.state = 'in')
       ON CONFLICT DO NOTHING`
    ).bind(campaignId, userId, fromSignup ? 1 : 0),
    env.DB.prepare(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
       SELECT ?1, ?2, 'member.add', 'campaign', ?3, ?4 WHERE changes() = 1`
    ).bind(crypto.randomUUID(), userId, campaignId, detail)
  ])
  return (inserted?.meta.changes ?? 0) > 0
}

const playersOf = (campaignId: string) => sql`(SELECT count(*) FROM ${schema.campaignMembers}
    WHERE ${schema.campaignMembers.campaignId} = ${campaignId}
      AND ${schema.campaignMembers.role} = 'player' AND ${schema.campaignMembers.ghost} = 0)`
const capacityOf = (campaignId: string) => sql`(SELECT ${schema.campaigns.capacity}
    FROM ${schema.campaigns} WHERE ${schema.campaigns.id} = ${campaignId})`

/** Whether a table's roster already holds as many players as it has seats. */
async function full(env: Env, campaignId: string): Promise<boolean> {
  const row = await db(env)
    .select({
      full: sql<number>`${capacityOf(campaignId)} IS NOT NULL AND ${playersOf(campaignId)} >= ${capacityOf(campaignId)}`
    })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  return row?.full === 1
}

/** Each refusal in a player's words. */
export const INVITE_REFUSALS = {
  unknown: 'That invite link isn’t one Kith.town knows. Ask whoever runs the campaign for theirs.',
  revoked: 'That invite link was replaced. Ask whoever runs the campaign for the new one.',
  ended: 'That campaign has ended, so it isn’t taking players.',
  full: 'That campaign is full. Ask whoever runs it whether a seat opens up.',
  removed: 'You were taken off that campaign. Ask whoever runs it if you’d like back on.',
  left: 'You left that campaign. Follow an invite to play in it again.'
} as const
