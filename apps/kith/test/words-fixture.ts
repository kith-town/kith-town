import { env } from 'cloudflare:test'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { db, schema } from '../src/db/index.ts'
import type { Env } from '../src/env.ts'

export type WordsEntry = { id?: string; slug: string; data: Record<string, unknown> }

/**
 * Replaces every collection's words with these entries, in order (null clears
 * them all).
 */
export async function setWords(entries: Record<string, WordsEntry[]> | null): Promise<void> {
  const d = db(env as Env)
  await d.delete(schema.words)
  for (const [collection, items] of Object.entries(entries ?? {})) {
    for (const [position, item] of items.entries()) {
      await d.insert(schema.words).values({
        collection,
        slug: item.slug,
        circleId: FIRST_CIRCLE_ID,
        data: item.data,
        position,
        ...(item.id ? { sourceId: item.id } : {})
      })
    }
  }
}
