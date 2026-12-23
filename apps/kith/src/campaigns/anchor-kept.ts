import { InvalidCampaign } from './invalid.ts'
import { nextEvening, sameTimeDaysLater, startsLike, type Cadenced } from './recurrence.ts'

/**
 * The anchor that keeps a campaign's next regular evening at the same moment in
 * a new time zone, with its numbering; undefined when it has no cadence.
 * Repeating the old anchor in a zone whose clocks change on other days, or not
 * at all, would move every evening by an hour. Sessions already made keep
 * their times.
 */
export function anchorKept(before: Cadenced, was: string, now: string): number | undefined {
  const next = nextEvening(before, was)
  if (!next || before.intervalWeeks === null) return undefined
  const days = (before.firstSessionNumber - next.number) * before.intervalWeeks * 7
  const anchor = sameTimeDaysLater(next.startsAt, days, now)
  // The new zone's clocks can have skipped that time on the first evening's own
  // day. No anchor there keeps it, so its GM says where to count from.
  if (!startsLike({ anchor, zone: now }, next.startsAt)) {
    throw new InvalidCampaign(
      'the clocks in that time zone skipped this time on its first day; choose a later session for it to count from along with it'
    )
  }
  return anchor
}
