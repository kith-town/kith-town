/**
 * The shape of every entry. One schema per collection: its name is the file in
 * `data/` and the URL segment (`/rules/how-to-cite/`). Every entry has a
 * `slug`, the only id links use, and the `source` page it came from.
 */
import { SLUG_PATTERN } from 'kithtown'
import { z } from 'zod'

const base = {
  slug: z.string().regex(SLUG_PATTERN),
  name: z.string().min(1),
  source: z.object({ book: z.string().min(1), page: z.number().int().positive() })
}

/** Paragraphs, with a blank line between them. */
export const Rule = z.strictObject({ ...base, text: z.string().min(1) })
export type Rule = z.infer<typeof Rule>

/** Every collection: a new one is a schema here, its file in `data/` and its import in `index.ts`. */
export const COLLECTIONS = { rules: Rule } as const
export type CollectionName = keyof typeof COLLECTIONS
export type Entity<C extends CollectionName> = z.infer<(typeof COLLECTIONS)[C]>
