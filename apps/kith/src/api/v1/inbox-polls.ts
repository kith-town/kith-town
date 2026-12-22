import { and, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import type { z } from '@hono/zod-openapi'
import { circleOf } from '../../circles/index.ts'
import { campaignPolls, type OpenPoll } from '../../console/campaign-polls.ts'
import { db, schema } from '../../db/index.ts'
import { SETTING_KEYS } from '../../db/settings.ts'
import type { Env } from '../../env.ts'
import type { PersonId } from '../../people.ts'
import { isClosedToAnswers, saidNone } from '../../polls/respond.ts'
import { wasAsked } from '../../polls/settle.ts'
import { circleIsStaging } from '../../projection/staging.ts'
import { loadProjectionTarget, sessionTitle } from '../../projection/target.ts'
import type { InboxItem } from './inbox-schemas.ts'
import { pollAccess } from './polls.ts'

/** `canAct`, remembered for one read of the inbox. */
type Acts = (circleId: string, campaignId?: string | null) => Promise<boolean>
type PollItem = Extract<z.infer<typeof InboxItem>, { kind: 'poll' }>

/**
 * The open date polls that wait on somebody. A poll asks its people here until
 * it stops taking answers, ticks and all, so they can change their mind, and
 * asks whoever runs the campaign to settle it once a date leads or the
 * answering is over. A campaign needs no Discord for either (Jrvs, Dec 22); one
 * that has it can answer and settle on the poll's post as well.
 */
export async function pollsWaiting(
  env: Env,
  userId: PersonId,
  now: Date,
  acts: Acts
): Promise<PollItem[]> {
  const d = db(env)
  const { campaigns, campaignMembers, circles, circleSettings, datePolls, signups } = schema
  const rows = await d
    .select({ poll: datePolls, campaign: campaigns })
    .from(datePolls)
    .innerJoin(campaigns, eq(campaigns.id, datePolls.campaignId))
    .where(
      and(
        eq(datePolls.status, 'open'),
        isNull(campaigns.offAt),
        ne(campaigns.state, 'CONCLUDED'),
        // Only campaigns that could be theirs; each is asked properly below.
        or(
          inArray(
            campaigns.id,
            d
              .select({ id: campaignMembers.campaignId })
              .from(campaignMembers)
              .where(and(eq(campaignMembers.userId, userId), eq(campaignMembers.ghost, 0)))
          ),
          inArray(
            campaigns.id,
            d
              .select({ id: signups.targetId })
              .from(signups)
              .where(
                and(
                  eq(signups.userId, userId),
                  eq(signups.targetType, 'campaign_forming'),
                  eq(signups.state, 'in')
                )
              )
          ),
          inArray(
            campaigns.circleId,
            d.select({ id: circles.id }).from(circles).where(eq(circles.ownerUserId, userId))
          ),
          inArray(
            campaigns.circleId,
            d
              .select({ id: circleSettings.circleId })
              .from(circleSettings)
              .where(
                and(
                  eq(circleSettings.key, SETTING_KEYS.adminUserId),
                  eq(circleSettings.value, userId)
                )
              )
          )
        )
      )
    )
    .all()

  const items: PollItem[] = []
  const tallied = new Map<string, OpenPoll[]>()
  for (const { poll, campaign } of rows) {
    const circleId = circleOf(campaign)
    const runs = (await acts(circleId, campaign.id)) || (await wasAsked(env, userId, poll))
    // A test campaign stays with whoever runs it, here as on the site.
    if (!runs && (campaign.staging === 1 || (await circleIsStaging(env, circleId)))) continue
    let polls = tallied.get(campaign.id)
    if (!polls) {
      polls = (await campaignPolls(env, campaign.id)).polls
      tallied.set(campaign.id, polls)
    }
    const open = polls.find(row => row.pollId === poll.id)
    // Settled between the two reads.
    if (!open) continue
    // A session can't move to an evening that has gone; a first day may be past (`settlePoll`).
    const dates = open.dates.filter(
      date => !poll.targetSessionId || date.startsAt * 1000 > now.getTime()
    )
    const closeOnly = dates.length === 0 || open.closeOnly
    const over = closeOnly || isClosedToAnswers(poll, now)
    // The same rule as answering it, so nobody is asked for dates it would refuse.
    const asks = !over && (await pollAccess(env, poll.id, userId))?.answers === true
    const settles = runs && (over || open.proposed.length > 0)
    if (!asks && !settles) continue

    const target = poll.targetSessionId
      ? await loadProjectionTarget(env, poll.targetSessionId)
      : undefined
    const mine = await answersOf(env, poll.id, userId)
    items.push({
      kind: 'poll',
      id: `poll:${poll.id}`,
      at: poll.createdAt,
      circleId,
      table: { id: campaign.id, name: campaign.name },
      pollId: poll.id,
      session: target
        ? {
            id: target.session.id,
            title: sessionTitle(target),
            startsAt: target.session.startsAt
          }
        : null,
      closesAt: poll.closesAt,
      roster: open.rosterSize,
      dates: dates.map(date => ({
        id: date.pollDateId,
        startsAt: date.startsAt,
        yes: date.yes,
        mine: mine.has(date.pollDateId),
        proposed: open.proposed.includes(date.pollDateId)
      })),
      // A tick on an evening that has gone answers nothing about the ones left.
      answered:
        dates.some(date => mine.has(date.pollDateId)) ||
        // A "none" they have ticked something since is no longer what they say.
        (mine.size === 0 && (await saidNone(env, poll.id, userId))),
      over,
      asks,
      settles,
      closeOnly
    })
  }
  return items
}

async function answersOf(env: Env, pollId: string, userId: PersonId): Promise<Set<string>> {
  const { pollDates, pollResponses } = schema
  const rows = await db(env)
    .select({ id: pollResponses.pollDateId })
    .from(pollResponses)
    .innerJoin(pollDates, eq(pollDates.id, pollResponses.pollDateId))
    .where(and(eq(pollDates.pollId, pollId), eq(pollResponses.userId, userId)))
    .all()
  return new Set(rows.map(row => row.id))
}
