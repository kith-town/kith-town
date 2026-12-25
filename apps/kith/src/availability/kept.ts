import { and, asc, eq, gt, inArray, isNull, notInArray, sql } from 'drizzle-orm'
import { sessionRosterOf } from '../campaigns/roster.ts'
import { personAvailability } from '../db/availability-table.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { type Availability, type AwayDates, clashOf, stillAhead } from './fits.ts'

/**
 * When people can play: the days of the week they usually can, and the dates they are away. Theirs
 * to say on Account, and read by whoever runs a campaign they are in, never by its other players.
 * It answers nothing for them: an evening they are away for still counts them in until they say
 * they can't make it.
 */

/** Somebody's own, with what is over left out. */
export async function availabilityOf(
  env: Env,
  person: PersonId
): Promise<{ days: number[]; away: AwayDates[]; timezone: string | null }> {
  const row = (await said(env, [person])).get(person)
  return {
    days: [...(row?.days ?? [])],
    away: [...(row?.away ?? [])],
    timezone: row?.timezone ?? null
  }
}

/** What each of them said, for those who said anything that still holds. */
async function said(
  env: Env,
  people: readonly PersonId[]
): Promise<ReadonlyMap<PersonId, Availability>> {
  if (people.length === 0) return new Map()
  const { users } = schema
  const rows = await db(env)
    .select({ kept: personAvailability, chosen: users.timezone })
    .from(personAvailability)
    .innerJoin(users, eq(users.id, personAvailability.userId))
    .where(and(inArray(personAvailability.userId, [...people]), isNull(users.offAt)))
    .all()
  const now = Math.floor(Date.now() / 1000)
  return new Map(
    rows.flatMap(({ kept, chosen }) => {
      const timezone = chosen ?? kept.timezone
      const away = stillAhead(kept.away, timezone, now)
      return kept.days.length + away.length > 0
        ? [[kept.userId, { days: kept.days, away, timezone }] as const]
        : []
    })
  )
}

/** Say either, or both; whichever is left out stays. Nothing left of them is no row. */
export async function putAvailability(
  env: Env,
  person: PersonId,
  change: { days?: number[] | undefined; away?: AwayDates[] | undefined },
  timezone: string
): Promise<void> {
  const d = db(env)
  const days = change.days && [...new Set(change.days)].sort((a, b) => a - b)
  const away =
    change.away &&
    stillAhead(change.away, timezone, Math.floor(Date.now() / 1000)).sort((a, b) =>
      a.from.localeCompare(b.from)
    )
  const set = { ...(days ? { days } : {}), ...(away ? { away } : {}) }
  await d.batch([
    d
      .insert(personAvailability)
      .values({ userId: person, timezone, ...set })
      .onConflictDoUpdate({
        target: personAvailability.userId,
        set: { ...set, timezone, updatedAt: sql`(unixepoch())` }
      }),
    d
      .delete(personAvailability)
      .where(
        and(
          eq(personAvailability.userId, person),
          eq(personAvailability.days, []),
          eq(personAvailability.away, [])
        )
      )
  ])
}

/** One of a campaign's people, and when they can play. */
export interface PartyMember {
  id: PersonId
  name: string
  days: number[]
  away: AwayDates[]
  timezone: string
}

export interface PartyAvailability {
  /** Those who said when they can play. */
  said: PartyMember[]
  /** Who else hasn't, by name. */
  quiet: string[]
  /** Sessions to come that somebody is away for and hasn't answered. */
  clashes: { sessionId: string; away: string[] }[]
}

/** When a campaign's people can play, its GM among them. Whether `reader` runs it is the caller's to ask. */
export async function partyAvailability(
  env: Env,
  campaignId: string,
  reader: PersonId
): Promise<PartyAvailability> {
  const d = db(env)
  const { sessions, attendance, users } = schema
  const roster = await sessionRosterOf(env, campaignId)
  const ids = roster.map(row => row.userId)
  if (ids.length === 0) return { said: [], quiet: [], clashes: [] }
  const [theirs, off, answers] = await Promise.all([
    said(env, ids),
    d
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, ids), sql`${users.offAt} IS NOT NULL`))
      .all(),
    d
      .select({
        sessionId: sessions.id,
        startsAt: sessions.startsAt,
        userId: attendance.userId,
        intent: attendance.intent
      })
      .from(sessions)
      .leftJoin(
        attendance,
        and(
          eq(attendance.sessionId, sessions.id),
          inArray(attendance.intent, ['in', 'out', 'maybe'])
        )
      )
      .where(
        and(
          eq(sessions.campaignId, campaignId),
          gt(sessions.startsAt, Math.floor(Date.now() / 1000)),
          notInArray(sessions.state, ['CANCELLED', 'PLAYED'])
        )
      )
      .orderBy(asc(sessions.startsAt))
      .all()
  ])
  const gone = new Set(off.map(row => row.id))
  const people = roster.filter(row => !gone.has(row.userId))
  const members = people.flatMap(({ userId: id, name }) => {
    const when = theirs.get(id)
    return when ? [{ id, name, ...when, days: [...when.days], away: [...when.away] }] : []
  })
  const starts = new Map(answers.map(row => [row.sessionId, row.startsAt]))
  const answered = new Set(answers.map(row => `${row.sessionId} ${row.userId}`))
  return {
    said: members,
    quiet: people
      .filter(row => !theirs.has(row.userId) && row.userId !== reader)
      .map(row => row.name),
    clashes: [...starts].flatMap(([sessionId, startsAt]) => {
      const away = members
        .filter(who => clashOf(who, startsAt) === 'away' && !answered.has(`${sessionId} ${who.id}`))
        .map(who => who.name)
      return away.length ? [{ sessionId, away }] : []
    })
  }
}

/** Those of the days nobody there is away for, or all of them where that leaves none. */
export async function withoutAway<T extends { startsAt: number }>(
  env: Env,
  people: readonly PersonId[],
  days: readonly T[]
): Promise<T[]> {
  const theirs = [...(await said(env, people)).values()]
  const free = days.filter(day => !theirs.some(who => clashOf(who, day.startsAt) === 'away'))
  return free.length ? free : [...days]
}
