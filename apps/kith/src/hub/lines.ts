import { and, eq, sql } from 'drizzle-orm'
import { db } from '../db/index.ts'
import { campaignLines } from '../db/line-table.ts'
import type { Env } from '../env.ts'
import { ORIGIN } from '../origins.ts'
import type { PersonId } from '../people.ts'
import type { GameRef } from './safety.ts'
import { suggestionStatements } from './suggestions.ts'

/**
 * A campaign's lines and veils (Lines and Veils, by Ron Edwards: see
 * `src/safety-credits.ts`). A line never comes up; a veil may, out of view.
 * Anybody in the campaign adds one at any time and everybody in it reads them.
 *
 * Nobody learns who added one: the row has no author and no time, and the GM
 * hears that there is one from an anonymous suggestion, which keeps the day. So nobody can take back their own
 * either: that is for whoever runs it.
 */
export { LINE_MAX } from '@kithtown/core/kith'
export const MAX_LINES = 60

export type LineKind = 'line' | 'veil'
export interface Line {
  id: string
  kind: LineKind
  body: string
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
    ...suggestionStatements(
      env,
      crypto.randomUUID(),
      game,
      person,
      // Never the words: a suggestion is read by more people, and doors, than the list is.
      `There’s a new entry in this campaign’s lines and veils: ${ORIGIN}/games/${game.id}#lines`,
      true
    )
  ])
  return 'added'
}

/** Take one off. False when it isn't on this campaign's list. */
export async function removeLine(env: Env, campaignId: string, id: string): Promise<boolean> {
  const gone = await db(env)
    .delete(campaignLines)
    .where(and(eq(campaignLines.id, id), eq(campaignLines.campaignId, campaignId)))
    .returning({ id: campaignLines.id })
  return gone.length > 0
}
