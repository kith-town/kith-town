import type { PersonId } from '../../people.ts'
import { asc, eq, inArray } from 'drizzle-orm'
import type { z } from '@hono/zod-openapi'
import type { Env } from '../../env.ts'
import { db, schema } from '../../db/index.ts'
import { circleOf } from '../../circles/index.ts'
import { listingFor } from '../../hub/listings.ts'
import { isCounted } from '../../hub/membership.ts'
import { personFrom } from '../../hub/people.ts'
import { isStagingParent } from '../../projection/staging.ts'
import { viewerIn } from './viewer.ts'
import { Poll } from './schemas.ts'

/**
 * Whether this viewer may see the poll, whether they are among those it names,
 * and whether it is theirs to answer. Undefined: they may not see it. A write
 * passes `viewerFor` that asks Discord afresh (`freshViewerIn`): the cached
 * flag only decides what a page shows.
 */
export async function pollAccess(
  env: Env,
  id: string,
  userId: PersonId | undefined,
  viewerFor: typeof viewerIn = viewerIn
): Promise<
  | {
      poll: typeof schema.datePolls.$inferSelect
      circleId: string
      named: boolean
      answers: boolean
    }
  | undefined
> {
  const d = db(env)
  const poll = await d.select().from(schema.datePolls).where(eq(schema.datePolls.id, id)).get()
  if (!poll) return undefined
  const circleId = circleOf(poll)
  const viewer = await viewerFor(env, userId, circleId)

  // A poll with no campaign was a game day's; Kith runs campaigns only now,
  // so it is nobody's to read.
  if (!poll.campaignId) return undefined
  // A campaign's poll asks its players, and only them: an organiser who
  // isn't playing reads it but doesn't tip it.
  const playing = await isCounted(env, poll.campaignId, userId)
  // Switched off with its GM's account, it is hidden from everybody.
  const campaign = await d
    .select({ offAt: schema.campaigns.offAt })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, poll.campaignId))
    .get()
  if (!campaign || campaign.offAt !== null) return undefined
  // Its players answer whatever its listing hides, but a test's poll stays its organisers'.
  if (
    !(await listingFor(env, 'campaign', poll.campaignId, viewer)) &&
    !(playing && !(await isStagingParent(env, { campaignId: poll.campaignId })))
  )
    return undefined
  return { poll, circleId, named: viewer.organiser || playing, answers: playing }
}

/**
 * One date poll: its dates, how many can make each, and the viewer's own
 * answers. A campaign's poll is for whoever can see the campaign, and names who
 * can make each date only to the people playing at it and its organisers.
 *
 * Only a yes is stored (`poll_responses`): somebody who answered and left a
 * date unpicked can't make it, and somebody with no row at all hasn't said.
 */
export async function pollOf(
  env: Env,
  id: string,
  userId: PersonId | undefined
): Promise<z.infer<typeof Poll> | undefined> {
  const access = await pollAccess(env, id, userId)
  if (!access) return undefined
  const { poll, circleId, named } = access
  const d = db(env)

  const dates = await d
    .select()
    .from(schema.pollDates)
    .where(eq(schema.pollDates.pollId, id))
    .orderBy(asc(schema.pollDates.startsAt), asc(schema.pollDates.id))
    .all()
  const responses = dates.length
    ? await d
        .select({ dateId: schema.pollResponses.pollDateId, user: schema.users })
        .from(schema.pollResponses)
        .innerJoin(schema.users, eq(schema.pollResponses.userId, schema.users.id))
        .where(
          inArray(
            schema.pollResponses.pollDateId,
            dates.map(date => date.id)
          )
        )
        .all()
    : []
  const answered = userId !== undefined && responses.some(r => r.user.id === userId)

  return Poll.parse({
    id: poll.id,
    circleId,
    campaignId: poll.campaignId,
    gameId: poll.gameId,
    status: poll.status,
    closesAt: poll.closesAt,
    dates: dates.map(date => {
      const yes = responses.filter(r => r.dateId === date.id)
      return {
        id: date.id,
        startsAt: date.startsAt,
        endsAt: date.endsAt,
        outcome: date.outcome,
        available: yes.length,
        people: named ? yes.map(r => personFrom(r.user)) : null,
        mine: answered ? yes.some(r => r.user.id === userId) : null
      }
    })
  })
}
