// What `<st-search>` lists. `search.ts` exports it.

/** One suggestion. */
export interface SearchResult {
  readonly id: string
  readonly label: string
  /** What it is: "Calling", "Creature". */
  readonly kicker?: string
  /** One line about it, under its name. */
  readonly description?: string
  /** Where picking it goes. */
  readonly href?: string
}

/** The results whose label contains every word of `query`, case-insensitively. */
export function filterResults(
  results: readonly SearchResult[],
  query: string
): readonly SearchResult[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return results.filter(result => {
    const label = result.label.toLowerCase()
    return words.every(word => label.includes(word))
  })
}
