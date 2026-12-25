import { eq, max } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { usualMinutes, YEAR_SECONDS } from '../sessions/add.ts'
import { campaignZone } from './clock.ts'
import { InvalidCampaign } from './invalid.ts'
import { heldTimes, isHeld } from './materialise.ts'
import { nearAndFar, newSlot, type Moving, type Regular } from './new-slot.ts'
import { occurrencesFrom } from './recurrence.ts'
import { inTheWay, regularSessions, type Moves } from './regular-move.ts'
import type { CampaignInput } from './write.ts'

/**
 * What a new cadence does to where it counts from, and to the sessions already
 * made. A number its GM gives with it stands, whatever was used before.
 */
export async function slotChange(
  env: Env,
  before: typeof schema.campaigns.$inferSelect,
  after: typeof schema.campaigns.$inferSelect,
  input: Partial<CampaignInput>,
  { zone, moving, now, seconds }: { zone: string; moving: Moving; now: number; seconds: number }
): Promise<{
  changes: { recurrenceAnchor?: number; firstSessionNumber?: number }
  moves: Moves
  kept: Regular[]
  /** How many numbered sessions it had when this was worked out: none when no day changes. */
  seen?: number
}> {
  const { recurrenceAnchor: anchor, intervalWeeks } = after
  const nothing = { changes: {}, moves: [], kept: [] }
  if (anchor === null || intervalWeeks === null) return nothing
  const picked = input.recurrenceAnchor ?? before.recurrenceAnchor
  if (picked === before.recurrenceAnchor && intervalWeeks === before.intervalWeeks) return nothing
  const regular = await regularSessions(env, before.id, now)
  const wasEvery = before.intervalWeeks ?? intervalWeeks
  const { firstSessionNumber: number } = input
  // The one it has already, sent along with the rest, is no new number.
  if (number !== undefined && number !== before.firstSessionNumber) {
    if (regular.made.length === 0) return nothing
    const same = newSlot(regular, {
      anchor,
      intervalWeeks,
      timezone: zone,
      now,
      moving: 'all',
      wasEvery
    })
    // The number its sessions already have there, said along with it.
    const agrees =
      same.moves.length === 0 && same.anchor === anchor && same.firstSessionNumber === number
    if (agrees) return nothing
    throw new InvalidCampaign(
      'Its sessions keep their numbers when its day changes. Save the new day first, then the number.'
    )
  }
  const { made, others, off } = regular
  if (made.length === 0) {
    // None can move, but a day counted from long ago still leaves their weeks to them. One picked ahead is up to its GM.
    const ahead = [...others, ...off].some(one => one.startsAt > now)
    if (before.recurrenceAnchor !== null && anchor <= now && ahead) {
      const next = newSlot(regular, {
        anchor,
        intervalWeeks,
        timezone: zone,
        now,
        moving: 'all',
        wasEvery
      })
      // Its own count may be past every number used, as from an anchor long ago.
      const evenings = Math.round((next.anchor - anchor) / (intervalWeeks * 7 * 86_400))
      const first = Math.max(next.firstSessionNumber, after.firstSessionNumber + evenings)
      return {
        changes: { recurrenceAnchor: next.anchor, firstSessionNumber: first },
        moves: [],
        kept: [],
        seen: regular.seen
      }
    }
    const { near, far } = nearAndFar(regular, { wasEvery, now })
    // Dates skipped far ahead have used numbers the evenings before them still need.
    const reached = far.length ? near.highest : undefined
    const first = await numberCarriedOn(env, after, anchor, intervalWeeks, reached)
    return {
      changes: first === undefined ? {} : { firstSessionNumber: first },
      moves: [],
      kept: [],
      seen: regular.seen
    }
  }
  const slot = newSlot(regular, { anchor, intervalWeeks, timezone: zone, now, moving, wasEvery })
  const { moves, firstSessionNumber } = slot
  // The first: the rest are as far apart as it plays, which may be months.
  const [next] = moves
  if (next && next.startsAt > now + YEAR_SECONDS)
    throw new InvalidCampaign('That is more than a year away. Pick a start within a year.')
  const inWay = moves.length > 0 && (await inTheWay(env, before.id, moves, seconds))
  if (inWay) {
    const name = inWay.number === null ? (inWay.title ?? 'A session') : `Session ${inWay.number}`
    const on = new Date(inWay.startsAt * 1000).toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      timeZone: zone
    })
    throw new InvalidCampaign(
      `${name} is already on ${on}, where another would move to. Move that one or call it off first, or leave these where they are.`
    )
  }
  return {
    changes: { recurrenceAnchor: slot.anchor, firstSessionNumber },
    moves,
    kept: slot.kept,
    seen: regular.seen
  }
}

/**
 * The number a new cadence's anchor needs for the first evening still to come
 * that no regular session holds (`heldTimes`) to be one past every number used: a
 * special there may yet be called off, and its evening made after all; or nothing when none has been. Called-off sessions count: a
 * number the cadence once made is an id already used (`materialiseHorizon`).
 * Nothing too when its own first number has already counted past them all, as
 * from an anchor long ago.
 */
async function numberCarriedOn(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  anchor: number,
  intervalWeeks: number,
  /** The highest number used, where not every one counts. */
  reached?: number
): Promise<number | undefined> {
  const used = await db(env)
    .select({ highest: max(schema.sessions.number) })
    .from(schema.sessions)
    .where(eq(schema.sessions.campaignId, campaign.id))
    .get()
  const highest = reached ?? used?.highest ?? null
  if (highest === null) return undefined
  const now = new Date()
  const held = (await heldTimes(env, campaign.id, now)).filter(one => one.regular)
  const next = occurrencesFrom({
    anchor,
    intervalWeeks,
    // Zero, so an evening's number is how many intervals it is past the anchor.
    firstSessionNumber: 0,
    from: Math.floor(now.getTime() / 1000),
    count: held.length + 1,
    timezone: await campaignZone(env, campaign),
    durationMinutes: await usualMinutes(env, campaign)
  }).find(evening => !isHeld(held, evening))
  if (!next || campaign.firstSessionNumber + next.number > highest) return undefined
  return highest + 1 - next.number
}
