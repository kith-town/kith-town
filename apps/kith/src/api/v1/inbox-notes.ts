import type { z } from '@hono/zod-openapi'
import type { schema } from '../../db/index.ts'
import { isLineNote } from '../../hub/line-note.ts'
import { personFrom } from '../../hub/people.ts'
import type { InboxItem } from './inbox-schemas.ts'

type Item = z.infer<typeof InboxItem>

/** One unread in the suggestion box, whose words it is (nobody, left anonymously) and its game. */
export interface Note {
  note: typeof schema.suggestions.$inferSelect
  user: typeof schema.users.$inferSelect | null
  game: { circleId: string; campaignId: string | null; name: string }
}

/** The suggestion box, in the inbox: what somebody wrote, and once a campaign that its lines and veils have more on them. */
export function noteItems(notes: Note[]): Item[] {
  const said: Item[] = []
  const lines = new Map<string, Item>()
  for (const { note, user, game } of notes) {
    const about = {
      // Midnight of the day for an anonymous one: its order says nothing more.
      at: note.createdAt,
      circleId: game.circleId,
      table: game.campaignId ? { id: game.campaignId, name: game.name } : null,
      game: game.name,
      suggestionId: note.id
    }
    if (isLineNote(note)) {
      const known = lines.get(note.gameId)
      if (!known || known.at < about.at)
        lines.set(note.gameId, { kind: 'lines', id: `lines:${note.gameId}`, ...about })
    } else {
      said.push({
        kind: 'suggestion',
        id: `suggestion:${note.id}`,
        ...about,
        body: note.body,
        author: user ? personFrom(user) : null,
        dayOnly: note.authorUserId === null
      })
    }
  }
  return [...said, ...lines.values()]
}
