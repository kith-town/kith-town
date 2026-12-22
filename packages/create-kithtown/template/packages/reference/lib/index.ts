/** The game's data, parsed against its schemas on first use. */
import rules from '../data/rules.json'
import { COLLECTIONS, type CollectionName, type Entity } from './schemas'

export * from './schemas'

const RAW: Record<CollectionName, unknown> = { rules }
const parsed = new Map<CollectionName, unknown[]>()

/** Every entry in a collection. Throws on data its schema refuses. */
export function all<C extends CollectionName>(collection: C): Entity<C>[] {
  const entries = parsed.get(collection) ?? COLLECTIONS[collection].array().parse(RAW[collection])
  parsed.set(collection, entries)
  return entries as Entity<C>[]
}

/** One entry by slug, or undefined. */
export function bySlug<C extends CollectionName>(
  collection: C,
  slug: string
): Entity<C> | undefined {
  return all(collection).find(entry => entry.slug === slug)
}
