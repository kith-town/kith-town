import { asc, eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { type RosterMember, sessionRosterOf } from '../campaigns/roster.ts'
import type { AttendanceRow } from './render.ts'
import { unnamed } from '../people.ts'

/**
 * Who has said what, in the order they said it — and, since phase 2, who has not
 * said anything at all.
 *
 * The roster is the second half of the question the post asks. "Four in" reads
 * very differently when the campaign has five players than when it has nine, and
 * until `campaign_members` existed the post could only show the people who had
 * answered. It can now show the silence too.
 *
 * Silence is not a "no". Anyone on the roster who has not answered comes back
 * with a null intent, exactly like somebody who has a row but has not chosen —
 * the renderer is what decides how that reads, and it never reads as "out".
 *
 * The name is the cache in `users`, refreshed on every click; it is a display
 * convenience and never an identity. The id is the identity.
 */
export async function attendanceRows(env: Env, sessionId: string): Promise<AttendanceRow[]> {
  const rows = await db(env)
    .select({
      userId: schema.attendance.userId,
      intent: schema.attendance.intent,
      note: schema.attendance.note,
      username: schema.users.username,
      globalName: schema.users.globalName,
      discordId: schema.users.discordId
    })
    .from(schema.attendance)
    .leftJoin(schema.users, eq(schema.attendance.userId, schema.users.id))
    .where(eq(schema.attendance.sessionId, sessionId))
    .orderBy(asc(schema.attendance.updatedAt), asc(schema.attendance.userId))
    .all()

  // Asked before the answers are shaped, because whether somebody is *on* the
  // roster is now part of the row rather than a second list appended to it: the
  // veto rule reads it, and an `out` from somebody who has left the table must
  // not hold an evening the table is still having.
  const roster = await rosterFor(env, sessionId)
  const assigned = new Set(roster.map(member => member.userId))

  const answered: AttendanceRow[] = rows.map(row => ({
    userId: row.userId,
    discordId: row.discordId,
    name: row.globalName ?? row.username ?? unnamed(row.discordId),
    intent: row.intent,
    note: row.note,
    onRoster: assigned.has(row.userId)
  }))

  // Anyone already holding a row is already in the list, whatever they said —
  // including somebody who has since left the roster, because they answered and
  // that answer is still true of them.
  const heard = new Set(answered.map(row => row.userId))
  const silent = roster
    .filter(member => !heard.has(member.userId))
    .map(member => ({
      userId: member.userId,
      discordId: member.discordId,
      name: member.name,
      intent: null,
      note: null,
      // By definition: this list *is* the roster.
      onRoster: true
    }))

  return [...answered, ...silent]
}

/**
 * Who this session is for: its campaign's roster, `campaign_members`, and
 * whoever has a place while it is still forming (`sessionRosterOf`).
 */
async function rosterFor(env: Env, sessionId: string): Promise<RosterMember[]> {
  const row = await db(env)
    .select({ campaignId: schema.sessions.campaignId })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, sessionId))
    .get()

  if (row?.campaignId) return sessionRosterOf(env, row.campaignId)
  // A session with no campaign has no roster to be silent.
  return []
}
