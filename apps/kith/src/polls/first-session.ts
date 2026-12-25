import { and, eq, isNull, ne } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { sessionRosterOf } from '../campaigns/roster.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { addSession } from '../sessions/add.ts'

/**
 * The date that won, as a session: what a campaign still getting ready, with no regular time,
 * gets from "Find a date". It is its Session 0, or the next part of one, as "Add a Session 0"
 * would make it, so the campaign doesn't start before its GM gives it a regular time.
 *
 * Whoever ticked that date is in, and needn't say so again. `closing` settles the poll in the
 * same batch: a session made by a press that then failed would stand beside the date picked next.
 * False when the date can't be one any more, and then nothing is written.
 */
export async function addFirstSession(
  env: Env,
  campaign: typeof schema.campaigns.$inferSelect,
  date: { id: string; startsAt: number; endsAt: number },
  openedBy: PersonId | null,
  closing: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]
): Promise<boolean> {
  const { attendance, pollResponses, sessions } = schema
  const d = db(env)
  const roster = new Set((await sessionRosterOf(env, campaign.id)).map(row => row.userId))
  const said = await d
    .select({ userId: pollResponses.userId })
    .from(pollResponses)
    .where(and(eq(pollResponses.pollDateId, date.id), eq(pollResponses.available, 1)))
    .all()
  const coming = said.filter(row => roster.has(row.userId))
  const answers = (sessionId: string): BatchItem<'sqlite'>[] =>
    coming.length === 0
      ? []
      : [
          d
            .insert(attendance)
            .values(coming.map(({ userId }) => ({ sessionId, userId, intent: 'in' as const })))
            .onConflictDoNothing()
        ]

  const standing = and(eq(sessions.campaignId, campaign.id), ne(sessions.state, 'CANCELLED'))
  const have = await d.$count(sessions, and(standing, isNull(sessions.number)))
  const added = await addSession(
    env,
    campaign,
    {
      startsAt: date.startsAt,
      durationMinutes: Math.round((date.endsAt - date.startsAt) / 60),
      // As the site offers it (`nextZeroName` in web/src/session-zero.ts).
      title: have === 0 ? 'Session 0' : `Session 0, part ${have + 1}`
    },
    openedBy,
    new Date(),
    sessionId => [...answers(sessionId), ...closing]
  )
  if (added.ok) return true
  if (added.why !== 'taken') return false

  // Its GM added one at that very time by hand: that is the session.
  const session = await d
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(standing, eq(sessions.startsAt, date.startsAt)))
    .get()
  if (!session) return false
  await d.batch([...closing, ...answers(session.id)])
  return true
}
