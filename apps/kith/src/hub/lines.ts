import { and, eq, ne, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { campaignLines } from '../db/line-table.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { lineNote, readLineNotes } from './line-note.ts'
import { isPlayingIn } from './membership.ts'
import type { GameRef } from './safety.ts'
import { suggestionStatements } from './suggestions.ts'
import { canAct } from './visibility.ts'

/**
 * A campaign's lines and veils (Lines and Veils, by Ron Edwards: see
 * `src/safety-credits.ts`). A line never comes up; a veil may, out of view.
 * Anybody in the campaign adds one at any time and everybody in it reads them.
 *
 * Nobody learns who added one: the row has no author and no time, and the GM
 * hears that there is one from an anonymous suggestion, which keeps the day. So nobody can change or take back
 * their own either: that is for whoever runs it.
 */
export { LINE_MAX } from '@kithtown/core/kith'
export const MAX_LINES = 60

export type LineKind = 'line' | 'veil'
export interface Line {
  id: string
  kind: LineKind
  body: string
}

/**
 * Whose list it is: the people in the campaign. Whoever runs its circle has it only where the
 * campaign has no GM of its own, as one brought over from a game site: they are its GM then.
 */
export async function hasLines(
  env: Env,
  campaign: { id: string; circleId: string },
  person: PersonId
): Promise<boolean> {
  if (await isPlayingIn(env, 'campaign', campaign.id, person)) return true
  if (!(await canAct(env, person, { circleId: campaign.circleId }))) return false
  const { campaignMembers } = schema
  const gm = await db(env)
    .select({ userId: campaignMembers.userId })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, campaign.id), eq(campaignMembers.role, 'gm')))
    .get()
  return gm === undefined
}

/** The list, by its words: any other order could say which is newest. */
export async function linesOf(env: Env, campaignId: string): Promise<Line[]> {
  const rows = await db(env)
    .select({
      id: campaignLines.id,
      kind: campaignLines.kind,
      body: campaignLines.body
    })
    .from(campaignLines)
    .where(eq(campaignLines.campaignId, campaignId))
    .all()
  return rows.sort((a, b) => a.body.localeCompare(b.body) || (a.id < b.id ? -1 : 1))
}

/** Add one. The same subject twice is one entry, and the stricter of the two: a line. */
export async function addLine(
  env: Env,
  game: GameRef,
  person: PersonId,
  kind: LineKind,
  body: string
): Promise<'added' | 'full'> {
  const now = await linesOf(env, game.id)
  const subject = body.toLowerCase()
  const same = now.find(line => line.body.toLowerCase() === subject)
  if (same && (same.kind === kind || kind === 'veil')) return 'added'
  if (!same && now.length >= MAX_LINES) return 'full'
  const d = db(env)
  // Together, so one that is on the list is one its GM heard of. A GM's own goes
  // the same way: with several GMs, a missing note would say it was one of them.
  await d.batch([
    d
      .insert(campaignLines)
      .values({ id: crypto.randomUUID(), campaignId: game.id, kind, body, subject })
      .onConflictDoUpdate({
        target: [campaignLines.campaignId, campaignLines.subject],
        set: { kind: 'line' },
        setWhere: sql`excluded.kind = 'line'`
      }),
    ...suggestionStatements(env, crypto.randomUUID(), game, person, lineNote(game.id), true)
  ])
  return 'added'
}

/**
 * Say one another way, or make it the other kind. 'taken' when another entry is that subject
 * already: which of the two stands is the GM's to say, by taking one off.
 */
export async function changeLine(
  env: Env,
  campaignId: string,
  id: string,
  kind: LineKind,
  body: string
): Promise<'changed' | 'gone' | 'taken'> {
  const subject = body.toLowerCase()
  const here = eq(campaignLines.campaignId, campaignId)
  const taken = await db(env)
    .select({ id: campaignLines.id })
    .from(campaignLines)
    .where(and(here, eq(campaignLines.subject, subject), ne(campaignLines.id, id)))
    .get()
  if (taken) return 'taken'
  const changed = await db(env)
    .update(campaignLines)
    .set({ kind, body, subject })
    .where(and(here, eq(campaignLines.id, id)))
    .returning({ id: campaignLines.id })
  if (changed.length === 0) return 'gone'
  await readLineNotes(env, campaignId)
  return 'changed'
}

/** Take one off. False when it isn't on this campaign's list. */
export async function removeLine(env: Env, campaignId: string, id: string): Promise<boolean> {
  const gone = await db(env)
    .delete(campaignLines)
    .where(and(eq(campaignLines.id, id), eq(campaignLines.campaignId, campaignId)))
    .returning({ id: campaignLines.id })
  // Whoever takes one off has read the list, so nothing on it is news any more.
  if (gone.length > 0) await readLineNotes(env, campaignId)
  return gone.length > 0
}
