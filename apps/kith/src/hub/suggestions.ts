import type { PersonId } from '../people.ts'
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { adminUser, dmOnce, runnerOf } from '../discord/admin-dm.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import type { Env } from '../env.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { ORIGIN } from '../origins.ts'
import { isLineNote, linesUrl, readLineNotes } from './line-note.ts'
import { type GameRef, gameNamed } from './safety.ts'

/** The suggestion box on a game's home base: words for whoever runs it, with a name or without. */
export { SUGGESTION_MAX } from '@kithtown/core/kith'

/**
 * Leave a suggestion. Anonymous means the row has no author and keeps only the
 * day, and nothing else written here or anywhere names them.
 */
export async function leaveSuggestion(
  env: Env,
  game: GameRef,
  userId: PersonId,
  body: string,
  anonymous: boolean
): Promise<{ id: string }> {
  const id = crypto.randomUUID()
  await db(env).batch(suggestionStatements(env, id, game, userId, body, anonymous))
  return { id }
}

/** The two writes of one, for a batch with whatever it is about (`./lines.ts`). */
export function suggestionStatements(
  env: Env,
  id: string,
  game: GameRef,
  userId: PersonId,
  body: string,
  anonymous: boolean
) {
  const now = Math.floor(Date.now() / 1000)
  const d = db(env)
  return [
    d.insert(schema.suggestions).values({
      id,
      gameKind: game.kind,
      gameId: game.id,
      authorUserId: anonymous ? null : userId,
      body,
      createdAt: anonymous ? now - (now % 86_400) : now
    }),
    // The GM hears about it by DM, on the next drain.
    rearmStatement(d, [
      {
        id: `${SUGGESTION_JOB}:${id}`,
        kind: SUGGESTION_JOB,
        payload: { suggestionId: id },
        runAt: now
      }
    ])
  ] as const
}

export const SUGGESTION_JOB = 'suggestion.notify'

/**
 * Tell whoever runs the game about a new suggestion, by DM: the campaign's GM,
 * or Kith's admin for a board game. Anonymous stays anonymous. Nobody to tell,
 * or DMs closed, leaves it in the console's suggestion box, where it always is.
 */
export async function notifySuggestion(env: Env, id: string): Promise<void> {
  const row = await db(env)
    .select()
    .from(schema.suggestions)
    .where(eq(schema.suggestions.id, id))
    .get()
  if (!row) return
  const { name, circleId } = await gameNamed(env, row.gameKind, row.gameId)
  const to =
    (row.gameKind === 'campaign' ? await runnerOf(env, { campaignId: row.gameId }) : undefined) ??
    (await adminUser(env, circleId))
  if (!to) return
  const author = row.authorUserId
    ? await db(env).select().from(schema.users).where(eq(schema.users.id, row.authorUserId)).get()
    : undefined
  const from = author
    ? escapeMarkdown(author.globalName ?? author.username ?? 'Somebody')
    : 'Somebody, anonymously,'
  const lines = isLineNote(row)
  const quoted = row.body
    .split('\n')
    .map(line => `> ${escapeMarkdown(line)}`)
    .join('\n')
  await dmOnce(env, {
    to,
    circleId,
    targetId: `suggestion:${id}`,
    label: 'dm',
    payload: {
      content: lines
        ? `**New line or veil in ${escapeMarkdown(name)}.** Open the list: ${linesUrl(row.gameId)}`
        : [
            `**Suggestion box, ${escapeMarkdown(name)}.** ${from} left this:`,
            quoted,
            '',
            `-# All of them: ${ORIGIN}/inbox`
          ]
            .join('\n')
            .slice(0, 2000),
      components: [],
      allowed_mentions: { parse: [], roles: [] }
    }
  })
}

// ---------------------------------------------------------------------------
// Marking a suggestion read
// ---------------------------------------------------------------------------

/**
 * Mark a suggestion read, or new again. Logged as the organiser who did it,
 * and as the suggestion's id alone: never anything about who wrote it.
 */
export async function markSuggestion(
  env: Env,
  id: string,
  read: boolean,
  actorId: PersonId
): Promise<boolean> {
  const d = db(env)
  const found = await d.select().from(schema.suggestions).where(eq(schema.suggestions.id, id)).get()
  if (!found) return false
  await d.batch([
    d
      .update(schema.suggestions)
      .set({ readAt: read ? Math.floor(Date.now() / 1000) : null })
      .where(eq(schema.suggestions.id, id)),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actorId,
      action: read ? 'suggestion.read' : 'suggestion.unread',
      targetType: 'suggestion',
      targetId: id,
      detail: {}
    })
  ])
  if (read && isLineNote(found)) await readLineNotes(env, found.gameId)
  return true
}
