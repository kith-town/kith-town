import { sameClock, sameTimeDaysLater } from './recurrence.ts'

/**
 * What a new regular slot does to the sessions already made for the old one.
 *
 * Pure, and shared with the site: the Settings tab says what will move before
 * it is saved, by the same arithmetic that then moves it.
 */

/** A regular session: one the cadence made, or one that holds its place in the numbers. */
export interface Regular {
  number: number
  startsAt: number
}

/** The regular sessions a campaign has. */
export interface RegularSessions<S extends Regular = Regular> {
  /** Made by the cadence, still to come, and where it put them: these can move. In order of day. */
  made: S[]
  /** The rest that stand: played, or on a day a person, a date poll or a lock has settled. */
  others: Regular[]
  /** Called off, and still to come: their weeks stay off. */
  off: Regular[]
  /** The highest number used, called off or not. */
  highest: number
  /** The numbers its GM's own sessions have, added by hand: no evening of the cadence is theirs. */
  byHand: number[]
}

/** All of them, all but the next one, or none. */
export type Moving = 'all' | 'rest' | 'none'

export interface NewSlot<S extends Regular = Regular> {
  anchor: number
  firstSessionNumber: number
  /** The first evening of it that a session moves to, or is made for. */
  first: number
  /** Only those whose start changes. */
  moves: { session: S; startsAt: number }[]
  /** Where it has the weeks of those that don't move: called off, or put off by hand. */
  kept: Regular[]
}

const DAY_SECONDS = 86_400
const HALF_WEEK = 3.5 * DAY_SECONDS
/** What a clock change can take off a gap, and more. */
const CLOCKS = 2 * 3600

/**
 * The sessions up to the first evening not made yet, and those far past it: dates skipped months
 * ahead are called off before the clock gets there (`src/sessions/skip.ts`), and nothing starts after them.
 */
export function nearAndFar<S extends Regular>(
  regular: RegularSessions<S>,
  { wasEvery, now }: { wasEvery: number; now: number }
): { near: RegularSessions<S>; far: Regular[] } {
  const { made, others, off, byHand } = regular
  const all = [...made, ...others, ...off]
    .filter(one => !byHand.includes(one.number))
    .sort((a, b) => a.number - b.number)
  const at = all.findIndex((one, i) => {
    const last = all[i - 1]
    if (!last) return false
    const between = one.number - last.number - 1
    const hands = byHand.filter(hand => hand > last.number && hand < one.number).length
    // One that stands (put back on) waits longer: a session its GM named may have the evening before it.
    const evenings = off.some(({ number }) => number === one.number) ? 1.5 : 3.5
    return (
      between > hands &&
      one.startsAt - Math.max(now, last.startsAt) > evenings * wasEvery * 7 * DAY_SECONDS
    )
  })
  const first = all[at]
  if (!first) return { near: regular, far: [] }
  const far = all.slice(at)
  const isNear = (one: Regular) => !far.includes(one)
  const numbers = [...all.slice(0, at).map(one => one.number), ...byHand]
  return {
    near: {
      made: made.filter(isNear),
      others: others.filter(isNear),
      off: off.filter(isNear),
      highest: Math.max(...numbers.filter(number => number < first.number)),
      byHand
    },
    far
  }
}

/**
 * Where a new slot starts counting from, and where the sessions that move go.
 *
 * Every session keeps its number, a week called off stays off, and the first
 * new evening is at least half an interval after the last old one before it:
 * never two in a week, and never a week without one.
 */
export function newSlot<S extends Regular>(
  regular: RegularSessions<S>,
  {
    anchor,
    intervalWeeks,
    timezone,
    now,
    moving,
    wasEvery = intervalWeeks
  }: {
    /** When it plays from, as its GM picked it. */
    anchor: number
    intervalWeeks: number
    timezone: string
    /** Unix seconds. */
    now: number
    moving: Moving
    /** How many weeks apart it has played until now. */
    wasEvery?: number
  }
): NewSlot<S> {
  const { near, far } = nearAndFar(regular, { wasEvery, now })
  const { made, others, off, highest, byHand } = near
  const stepDays = intervalWeeks * 7
  const evening = (from: number, steps: number) =>
    sameTimeDaysLater(from, steps * stepDays, timezone)
  /** The first evening of the slot past that moment, and how many before it. */
  const firstPast = (moment: number) => {
    let steps = Math.max(0, Math.floor((moment - anchor) / (stepDays * DAY_SECONDS)) - 1)
    while (evening(anchor, steps) <= moment) steps++
    return { steps, startsAt: evening(anchor, steps) }
  }

  /**
   * What to count from, for that evening to have that number. A night the clocks
   * skip its time starts later than its GM picked, so none is counted from that.
   */
  const countedFrom = (
    steps: number,
    number: number
  ): { anchor: number; firstSessionNumber: number } => {
    // None is numbered below nought: from the evening that is it.
    if (number < 0) return countedFrom(steps - number, 0)
    const startsAt = evening(anchor, steps)
    if (sameClock(anchor, startsAt, timezone))
      return { anchor: startsAt, firstSessionNumber: number }
    return steps < number
      ? { anchor, firstSessionNumber: number - steps }
      : { anchor: evening(anchor, steps + 1), firstSessionNumber: number + 1 }
  }

  const handsPast = (number: number, to = highest) =>
    byHand.filter(one => one > number && one <= to).length
  const apartFrom = (from: number, to: number): number =>
    to < from ? -apartFrom(to, from) : to - from - handsPast(from, to)
  /**
   * How many evenings past that session another is: a week called off counts, a
   * number given by hand doesn't. Nor do those its GM skipped with a new first
   * number: it is no more than the weeks between them.
   */
  const between = (from: Regular, to: Regular): number => {
    if (to.startsAt < from.startsAt) return -between(to, from)
    const evenings = Math.round((to.startsAt - from.startsAt) / (wasEvery * 7 * DAY_SECONDS))
    const numbers = apartFrom(from.number, to.number)
    return numbers === 1
      ? 1
      : numbers < 1
        ? Math.max(1, evenings)
        : Math.min(numbers, Math.max(1, evenings))
  }
  /** One by one through those made between them, each of which has an evening. */
  const apart = (from: Regular, to: Regular): number => {
    if (from === to) return 0
    if (to.startsAt < from.startsAt) return -apart(to, from)
    const way = made.filter(
      one =>
        one !== from && one !== to && one.startsAt > from.startsAt && one.startsAt < to.startsAt
    )
    return [...way, to].reduce(
      ({ steps, last }, one) => ({ steps: steps + between(last, one), last: one }),
      { steps: 0, last: from }
    ).steps
  }

  /** The number to count that one as, for the evening after the last to have the next number. */
  const carriedOn = (one: S) => {
    const last = made.at(-1) ?? one
    return last.number + handsPast(last.number) - apart(one, last)
  }

  const [next] = made
  // A start picked ahead of the next one is where they go, on the same day of the week or not.
  if (next && (anchor <= now || anchor >= next.startsAt)) {
    const at = firstPast(next.startsAt - 1)
    const settled = made.every(one => evening(anchor, at.steps + apart(next, one)) === one.startsAt)
    // The next evening it makes is numbered past those added by hand, too.
    const counted = carriedOn(next)
    // Each is already where the new slot has it: only the day it counts from is new.
    if (settled)
      return {
        ...(at.steps <= counted
          ? { anchor, firstSessionNumber: counted - at.steps }
          : countedFrom(at.steps, counted)),
        first: next.startsAt,
        moves: [],
        kept: []
      }
  }

  const staying = moving === 'none' ? made : moving === 'rest' ? made.slice(0, 1) : []
  const going = made.slice(staying.length)
  const [lead] = going
  const number = lead?.number ?? highest + 1
  const gap = (stepDays * DAY_SECONDS) / 2
  const lastRegular = Math.max(
    now,
    ...[...made, ...others, ...off]
      .filter(one => !byHand.includes(one.number))
      .map(one => one.startsAt)
  )
  // A week called off was one of the old day's all the same.
  const standing = [...others, ...off].filter(
    one =>
      one.number < number &&
      // Added by hand for some way off, the regular ones don't wait for it.
      !(byHand.includes(one.number) && one.startsAt > lastRegular + stepDays * DAY_SECONDS + gap) &&
      // Put off past those that come after it, it says nothing of when they start.
      !made.some(later => later.number > one.number && later.startsAt < one.startsAt) &&
      // A start its GM picked, still to come, is up to them, however soon after one played.
      (one.startsAt > now || anchor <= now)
  )
  // By day, not number: those that stay are before the rest, whatever their GM numbered them.
  const before = [...staying, ...standing]
  const { steps, startsAt: first } = firstPast(
    Math.max(
      now,
      // Counted from long ago, each stays in its own week.
      ...(lead && anchor <= now ? [lead.startsAt - HALF_WEEK] : []),
      ...before.map(one => one.startsAt + gap - CLOCKS)
    )
  )
  return {
    ...countedFrom(steps, lead ? carriedOn(lead) : number),
    first,
    moves: going
      .map(session => ({
        session,
        startsAt: evening(anchor, steps + (lead ? apart(lead, session) : 0))
      }))
      .filter(({ session, startsAt }) => startsAt !== session.startsAt),
    kept: lead
      ? [...others, ...off, ...far]
          .filter(one => one.startsAt > now && !byHand.includes(one.number))
          .map(one => ({
            number: one.number,
            startsAt: evening(anchor, steps + apart(lead, one))
          }))
      : []
  }
}
