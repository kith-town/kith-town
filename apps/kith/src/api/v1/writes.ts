import type { PersonId } from '../../people.ts'
import { and, eq } from 'drizzle-orm'
import type { Env } from '../../env.ts'
import { db, schema } from '../../db/index.ts'
import { listingFor, type Listing } from '../../hub/listings.ts'
import { canAct, type Viewer } from '../../hub/visibility.ts'
import { loadProjectionTarget } from '../../projection/target.ts'
import { takesIntent } from '../../sessions/takes-intent.ts'
import { campaignTarget, track } from '../../obs/funnel.ts'
import { INVITE_REFUSALS, joinAsPlayer } from '../../campaigns/invites.ts'
import { askToJoin, withdrawAsk } from '../../campaigns/join-requests.ts'
import { leaveTable } from '../../campaigns/leave.ts'
import { keptOff } from '../../campaigns/seat-record.ts'
import { joinForming, leaveForming, type FormingOutcome } from '../../campaigns/forming-signup.ts'
import {
  isAtTable,
  isGhostAt,
  isOnRoster,
  NO_PLACE,
  NOT_PLAYING,
  ON_ROSTER
} from '../../campaigns/claims.ts'
import { answerPoll } from '../../polls/respond.ts'
import { pollAccess } from './polls.ts'
import { freshViewerIn } from './viewer.ts'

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
  const { startsAt: heldAt } = target.session
  await lock.setIntent({ sessionId, actor, intent, startsAt, heldAt })
  // Two writes, not one: the answer stands even if the note after it fails,
  // as it would if the two buttons were pressed one after the other.
  if (note !== undefined) await lock.setNote({ sessionId, actor, note })
  return { ok: true }
}

/**
 * Sign up to a campaign accepting signups. `seat` and `waitlist` ask to play in it,
 * for whoever runs it to answer (`askToJoin`); somebody who runs it themselves is in
 * at once. `interested` needs no answer and gives nothing: no seat, no role, nothing
 * only its people see. `out` gives any of it back.
 */
export async function signUp(
  env: Env,
  campaignId: string,
  actor: { person: PersonId },
  action: 'seat' | 'waitlist' | 'interested' | 'out',
  viewer: Viewer
): Promise<{ ok: true; outcome: SignUpOutcome; listing: Listing | undefined } | Refused> {
  const person = actor.person
  const done = async (outcome: SignUpOutcome) => ({
    ok: true as const,
    outcome,
    listing: await listingFor(env, 'campaign', campaignId, viewer)
  })
  if (action === 'out') {
    // Theirs to take back even where the campaign is out of their sight since.
    const asked = await withdrawAsk(env, campaignId, person)
    const outcome = await unSignUp(env, campaignId, person)
    if (asked || outcome === 'withdrawn') return done('withdrawn')
    if (outcome === 'not-forming') return { refused: 'closed', message: LEAVE_ELSEWHERE }
    const left = await done('not-claimed')
    return left.listing ? left : { refused: 'unknown', message: NO_LISTING }
  }

  // Visibility first: a campaign you cannot see is not one you can join.
  const listing = await listingFor(env, 'campaign', campaignId, viewer)
  if (!listing) return { refused: 'unknown', message: NO_LISTING }
  if (listing.mine === 'in' || listing.mine === 'waitlisted') return done('unchanged')
  if (listing.state === 'RUNNING' && listing.capacity !== null && listing.taken >= listing.capacity)
    return { refused: 'closed', message: INVITE_REFUSALS.full }
  if (!listing.open) return { refused: 'closed', message: NOT_ACCEPTING }
  if (await isOnRoster(env, campaignId, person)) return { refused: 'closed', message: ON_ROSTER }
  // Somebody whoever runs it took off doesn't put themselves back, here as by an invite.
  if (await keptOff(env, campaignId, person))
    return { refused: 'closed', message: INVITE_REFUSALS.removed }
  if (action === 'interested') {
    const outcome = await joinForming(env, campaignId, person, 'interested')
    if (outcome === 'not-forming')
      return {
        refused: 'closed',
        message: 'That campaign has started. Ask to join it if you’d like to play.'
      }
    if (outcome === 'no-such-campaign') return { refused: 'unknown', message: NO_LISTING }
    if (outcome === 'interested')
      await track(env, 'signup.made', {
        userId: person,
        target: campaignTarget(campaignId),
        detail: outcome
      })
    return done(outcome)
  }
  // Whoever runs its circle has nobody to ask.
  if (await canAct(env, person, { circleId: listing.circle.id, campaignId })) {
    const joined = await joinAsPlayer(env, { campaignId, state: listing.state }, person)
    if (!joined.ok) return { refused: 'closed', message: INVITE_REFUSALS[joined.why] }
    return done(joined.outcome === 'already' ? 'unchanged' : joined.outcome)
  }
  const asked = await askToJoin(env, campaignId, person)
  return asked === 'declined' ? { refused: 'closed', message: NOT_THIS_TIME } : done(asked)
}

export type SignUpOutcome =
  | 'seated'
  | 'waitlisted'
  | 'interested'
  | 'asked'
  | 'unchanged'
  | 'withdrawn'
  | 'not-claimed'

const NO_LISTING = 'Kith.town has no listing here, or it is not public.'
export const NOT_ACCEPTING = 'That campaign isn’t accepting sign-ups right now.'
const LEAVE_ELSEWHERE = 'That campaign has started. Leave it from its page instead.'
const NOT_THIS_TIME =
  'Whoever runs that campaign said not this time. If they send you an invite link, it still works.'

/** Out again: off its roster too, for a player on it, since that is being signed up as well. */
async function unSignUp(env: Env, campaignId: string, person: PersonId): Promise<FormingOutcome> {
  const campaign = await db(env)
    .select({ state: schema.campaigns.state })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  const seated = await isOnRoster(env, campaignId, person)
  // Left on the waitlist, or Interested, when it started: they have no seat, so nothing to ask first.
  if (campaign?.state === 'RUNNING' && !seated) {
    const left = await leaveTable(env, campaignId, person, { actor: person })
    return left === 'not-there' ? 'not-claimed' : 'withdrawn'
  }
  if (campaign?.state === 'FORMING' && seated) {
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
