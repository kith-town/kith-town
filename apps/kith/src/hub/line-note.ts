import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { ORIGIN } from '../origins.ts'

/** Where a campaign's lines and veils are: it opens the Safety tab. */
export const linesUrl = (campaignId: string) => `${ORIGIN}/campaigns/${campaignId}#lines`

/**
 * What a new line or veil (./lines.ts) leaves in the suggestion box. Never the words: a suggestion
 * is read by more people, and doors, than the list is. Notes already left are known by these very
 * words (`isLineNote`), so the address in them stays as it was: it redirects.
 */
export const lineNote = (campaignId: string) =>
  `There’s a new entry in this campaign’s lines and veils: ${ORIGIN}/games/${campaignId}#lines`

/** Whether a suggestion is that note, and not words somebody left. */
export const isLineNote = (note: {
  authorUserId: string | null
  gameKind: string
  gameId: string
  body: string
}) =>
  note.authorUserId === null && note.gameKind === 'campaign' && note.body === lineNote(note.gameId)

/** Read, all of a campaign's at once: they say the same, and one look at the list answers them. */
export async function readLineNotes(env: Env, campaignId: string): Promise<void> {
  const { suggestions } = schema
  await db(env)
    .update(suggestions)
    .set({ readAt: Math.floor(Date.now() / 1000) })
    .where(
      and(
        eq(suggestions.gameKind, 'campaign'),
        eq(suggestions.gameId, campaignId),
        isNull(suggestions.authorUserId),
        isNull(suggestions.readAt),
        eq(suggestions.body, lineNote(campaignId))
      )
    )
}
