import type { PersonId } from '../../people.ts'
import { and, eq } from 'drizzle-orm'
import type { Env } from '../../env.ts'
import { db, schema } from '../../db/index.ts'
import { listingFor, type Listing } from '../../hub/listings.ts'
import type { Viewer } from '../../hub/visibility.ts'
import { atTheDoor, checkLater, isProvisional } from '../../hub/server-door.ts'
import { loadProjectionTarget } from '../../projection/target.ts'
import { takesIntent } from '../../sessions/takes-intent.ts'
import { campaignTarget, track } from '../../obs/funnel.ts'
import { INVITE_REFUSALS } from '../../campaigns/invites.ts'
import { leaveTable } from '../../campaigns/leave.ts'
import { keptOff } from '../../campaigns/seat-record.ts'
import { joinForming, leaveForming, type FormingOutcome } from '../../campaigns/forming-signup.ts'
import { rearm } from '../../jobs/arm.ts'
import {
  isAtTable,
  isGhostAt,
  isOnRoster,
  NO_PLACE,
  NOT_PLAYING,
  ON_ROSTER
} from '../../campaigns/claims.ts'
import { roleJob } from '../../hub/game-role.ts'
import { answerPoll } from '../../polls/respond.ts'
import { pollAccess } from './polls.ts'
import { freshViewerIn } from './viewer.ts'
import { circleOfCampaign } from '../../circles/index.ts'

/**
 * The writes a player makes with a button, as one set of functions every door
 * calls: `/v1` (the site's doors included), and later the gateway and the bearer
 * door. Each goes through the same Durable Object lock its Discord button
 * does, so a click here and a click there can't both take the last seat, and
 * the click that crosses quorum confirms the session as a click in Discord
 * would. They answer an outcome, never a response: each door says it its own way.
 */

/** Why a write was refused, for the door to put into words and a status. */
export type Refused =
  | { refused: 'unknown'; message: string }
  | { refused: 'not-yours'; message: string }
  | { refused: 'closed'; message: string }
  | { refused: 'door'; message: string }

/** A signed-in person as the locks take them. Undefined when Kith has no row for them. */
export async function actorOf(
  env: Env,
  userId: PersonId
): Promise<{ person: PersonId } | undefined> {
  const user = await db(env)
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .get()
  return user ? { person: user.id } : undefined
}

/**
 * In, out or maybe on one session, and optionally a note beside it ("" takes
 * the note off). For the people at its table only.
 */
export async function answerSession(
  env: Env,
  sessionId: string,
  actor: { person: PersonId },
  intent: 'in' | 'out' | 'maybe',
  note?: string,
  /** The date they were shown. */
  startsAt?: number
): Promise<{ ok: true } | Refused> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return { refused: 'unknown', message: 'Kith.town doesn’t know that session.' }
  if (!target.campaign || !(await isAtTable(env, target.campaign.id, actor.person))) {
    return { refused: 'not-yours', message: NO_PLACE }
  }
  if (await isGhostAt(env, target.campaign.id, actor.person))
    return { refused: 'closed', message: NOT_PLAYING }
  if (!takesIntent(target.session))
    return { refused: 'closed', message: 'That session has stopped taking answers.' }

  const lock = env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(sessionId))
  await lock.setIntent({ sessionId, actor, intent, startsAt })
  // Two writes, not one: the answer stands even if the note after it fails,
  // as it would if the two buttons were pressed one after the other.
  if (note !== undefined) await lock.setNote({ sessionId, actor, note })
  return { ok: true }
}

/**
 * Sign up to a campaign still forming: a seat (`seat`; on a full table that is
 * the waitlist), the waitlist, Interested, or out again. A newly signed-up
 * player who is in the server is given the game's role; one waiting at the
 * door gets it when they arrive. A repeat click changes nothing and gives
 * nothing, so a role a GM took off stays off.
 */
export async function signUpForming(
  env: Env,
  campaignId: string,
  actor: { person: PersonId },
  action: 'seat' | 'waitlist' | 'interested' | 'out',
  viewer: Viewer
): Promise<
  | {
      ok: true
      outcome: Exclude<FormingOutcome, 'not-forming' | 'no-such-campaign'>
      listing: Listing | undefined
    }
  | Refused
> {
  // Visibility first: a campaign you cannot see is not one you can join.
  const listing = await listingFor(env, 'campaign', campaignId, viewer)
  if (!listing)
    return { refused: 'unknown', message: 'Kith.town has no listing here, or it is not public.' }
  if (action !== 'out') {
    if (!listing.open)
      return { refused: 'closed', message: 'That campaign has stopped taking signups.' }
    if (!listing.mine && (await isOnRoster(env, campaignId, actor.person)))
      return { refused: 'closed', message: ON_ROSTER }
    // Somebody whoever runs it took off doesn't put themselves back, here as by an invite:
    // nor is the server's door asked for them.
    if (await keptOff(env, campaignId, actor.person))
      return { refused: 'closed', message: INVITE_REFUSALS.removed }
    const refused = await doorRefusal(env, actor.person, await circleOfCampaign(env, campaignId))
    if (refused) return refused
  }
  const outcome =
    action === 'out'
      ? await unSignUp(env, campaignId, actor.person)
      : await joinForming(env, campaignId, actor.person, action)
  if (outcome === 'not-forming')
    return { refused: 'closed', message: 'That campaign has stopped taking signups.' }
  if (outcome === 'no-such-campaign')
    return { refused: 'unknown', message: 'Kith.town has no listing here, or it is not public.' }
  const joined = outcome === 'seated' || outcome === 'waitlisted' || outcome === 'interested'
  if (joined) {
    await track(env, 'signup.made', {
      userId: actor.person,
      target: campaignTarget(campaignId),
      detail: outcome
    })
    if (!(await isProvisional(env, actor.person, await circleOfCampaign(env, campaignId))))
      await rearm(db(env), [roleJob(actor.person, campaignId)])
  }
  return { ok: true, outcome, listing: await listingFor(env, 'campaign', campaignId, viewer) }
}

/** Out again: off its roster too, for a player on it, since that is being signed up as well. */
async function unSignUp(env: Env, campaignId: string, person: PersonId): Promise<FormingOutcome> {
  const campaign = await db(env)
    .select({ state: schema.campaigns.state })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  if (campaign?.state === 'FORMING' && (await isOnRoster(env, campaignId, person))) {
    const left = await leaveTable(env, campaignId, person, { actor: person })
    // Whoever runs it stays on it, and gives up only a signup from when they played.
    if (left !== 'runs') return 'withdrawn'
  }
  return leaveForming(env, campaignId, person)
}

/**
 * The dates somebody can make on a poll, all of them at once: an empty list is
 * "none of these work". For the people the poll was asked of (`pollAccess`).
 * The Discord post re-renders on the next click there, as send-only allows.
 */
export async function answerDates(
  env: Env,
  pollId: string,
  actor: { person: PersonId },
  pollDateIds: string[]
): Promise<{ ok: true } | Refused> {
  const access = await pollAccess(env, pollId, actor.person, freshViewerIn)
  if (!access?.answers) return { refused: 'unknown', message: 'Kith.town does not know that poll.' }
  const answer = await answerPoll(env, pollId, actor, pollDateIds)
  if (!answer.ok) {
    return answer.reason === 'closed'
      ? { refused: 'closed', message: 'That poll has stopped taking answers.' }
      : { refused: 'unknown', message: 'Kith.town does not know that poll.' }
  }
  return { ok: true }
}

/** "Not this time" at the server door, or nothing; Discord failing asks again later rather than refusing. */
export async function doorRefusal(
  env: Env,
  userId: PersonId,
  circleId: string
): Promise<Refused | undefined> {
  let standing: Awaited<ReturnType<typeof atTheDoor>>
  try {
    standing = await atTheDoor(env, userId, circleId)
  } catch (error) {
    // Discord being slow must not cost a member their seat. The signup goes
    // ahead, and a job asks again in a minute.
    console.warn('server membership check failed; checking again later', error)
    await checkLater(env, userId, circleId)
    return undefined
  }
  if (standing === 'declined') {
    return {
      refused: 'door',
      message:
        'Kith.town can’t sign you up here, because you haven’t been let into the Kith.town server.'
    }
  }
  return undefined
}
