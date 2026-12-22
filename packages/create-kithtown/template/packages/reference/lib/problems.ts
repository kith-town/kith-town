/** Everything wrong with the data, for `bun run validate` and the tests. */
import { type Diagnostic, findSelfCitations, findSlugCollisions } from 'kithtown'
import { GAME } from './game'
import { all, COLLECTIONS, type CollectionName } from './index'

/** Schema errors throw; the rest come back one line each: shared slugs and pages no book has. */
export function problems(): Diagnostic[] {
  const names = Object.keys(COLLECTIONS) as CollectionName[]
  const dataset = Object.fromEntries(names.map(name => [name, all(name)]))
  const citations = names.flatMap(file =>
    all(file).flatMap(({ slug, source: { book, page } }): Diagnostic[] =>
      page <= (GAME.books[book]?.pages ?? 0)
        ? []
        : [{ check: 'source', file, path: slug, message: `there is no page ${page} in "${book}"` }]
    )
  )
  return [...findSlugCollisions(dataset), ...findSelfCitations(dataset), ...citations]
}
