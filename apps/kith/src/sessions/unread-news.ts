import { and, eq, inArray, type SQL, sql } from 'drizzle-orm'
import { attendanceRows } from '../attendance/rows.ts'
import { type Db, db } from '../db/index.ts'
import { unreadNews } from '../db/news-table.ts'
import type { Env } from '../env.ts'
import { heard } from '../notify/heard.ts'
import type { PersonId } from '../people.ts'
import type { ProjectionTarget } from '../projection/target.ts'

/** What a change gives it, where it isn't called off or put back on. */
interface Changed {
  startsAt: number
  endsAt: number
  /** Whether it meets somewhere else. */
  placed: boolean
}

/**
 * For the batch that changes when or where a session is, calls it off or puts it
 * back on: news of it for each person it is for. Whoever still has some to read
 * keeps the date they knew before it, and what else is new since. `actor` knows
 * what they just did.
 *
 * `target` is the session as it stands before the batch.
 */
export async function unreadStatements(
  env: Env,
  target: ProjectionTarget,
  { actor = null, to }: { actor?: PersonId | null; to?: Changed } = {}
) {
  const { id, startsAt, endsAt, state } = target.session
  const moved = to !== undefined && to.startsAt !== startsAt
  const resized = to !== undefined && to.endsAt - to.startsAt !== endsAt - startsAt
  // A guest whose answer a poll cleared was told it moved, so they hear the rest
  // too; one who said they're out hears only that it is another day.
  const out = moved
    ? []
    : (await attendanceRows(env, id))
        .filter(row => !row.onRoster && row.intent === 'out')
        .map(row => row.userId)
  // Changed in name only, as to its usual place typed out, there is nothing to tell.
  const same = to !== undefined && !moved && !resized && !to.placed
  const people = same
    ? []
    : (await heard(env, target, true)).filter(who => who !== actor && !out.includes(who))
  const d = db(env)
  return [
    d
      .insert(unreadNews)
      .select(
        sql`SELECT ${id}, value, ${startsAt}, ${Number(state === 'CANCELLED')}, ${Number(moved)},
            ${Number(resized)}, ${Number(to?.placed ?? false)}, unixepoch()
          FROM json_each(${JSON.stringify(people)})
          WHERE value IN (SELECT discord_id FROM users)`
      )
      .onConflictDoUpdate({
        target: [unreadNews.sessionId, unreadNews.userId],
        set: {
          at: sql`excluded.at`,
          off: sql`max(unread_news.off, excluded.off)`,
          moved: sql`max(unread_news.moved, excluded.moved)`,
          resized: sql`max(unread_news.resized, excluded.resized)`,
          placed: sql`max(unread_news.placed, excluded.placed)`
        }
      }),
    dropUnread(d, id, actor === null ? out : [...out, actor])
  ] as const
}

const dropUnread = (d: Db, sessionId: string, people: PersonId[]) =>
  d
    .delete(unreadNews)
    .where(and(eq(unreadNews.sessionId, sessionId), inArray(unreadNews.userId, people)))

/** They said Got it, to news of the session as `sequence` and `off` have it. Whether it still stood so. */
export const readNews = (
  env: Env,
  sessionId: string,
  person: PersonId,
  { sequence, off }: { sequence: number; off: boolean }
): Promise<boolean> =>
  drop(
    env,
    sessionId,
    person,
    sql`s.ics_sequence = ${sequence} AND (s.state = 'CANCELLED') = ${Number(off)}`
  )

/**
 * They answered for the date it has, so they know it. A new length or place
 * stays unread: an answer doesn't say they saw that.
 */
export const readByAnswering = (
  env: Env,
  sessionId: string,
  person: PersonId,
  startsAt: number
): Promise<boolean> =>
  drop(
    env,
    sessionId,
    person,
    sql`s.starts_at = ${startsAt} AND s.state <> 'CANCELLED'
      AND unread_news.resized = 0 AND unread_news.placed = 0`
  )

/** Only while it stands as they were shown it (`stands`): what changed meanwhile stays unread. */
async function drop(env: Env, sessionId: string, person: PersonId, stands: SQL): Promise<boolean> {
  const read = await db(env)
    .delete(unreadNews)
    .where(
      and(
        eq(unreadNews.sessionId, sessionId),
        eq(unreadNews.userId, person),
        sql`EXISTS (SELECT 1 FROM sessions s WHERE s.id = ${sessionId} AND ${stands})`
      )
    )
    .returning({ sessionId: unreadNews.sessionId })
  return read.length > 0
}
