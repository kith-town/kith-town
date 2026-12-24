/** An official errata document. */
export interface ErrataSource {
  /** A slug. */
  readonly id: string
  readonly title: string
  /** The book it corrects. */
  readonly corrects: string
  /** ISO date, e.g. "2026-08-25". */
  readonly date: string
  readonly url: string
}

/**
 * One correction, mapped to the entity it touches. Errata are often not open content, so the note
 * is the site's own words, never the errata's text.
 */
export interface ErrataEntry {
  /** An `ErrataSource` id. */
  readonly errata: string
  readonly collection: string
  readonly slug: string
  /** `in-srd`: the SRD carries the correction. `not-in-srd`: it does not, and the data follows the SRD. */
  readonly status: 'in-srd' | 'not-in-srd'
  readonly note: string
}

/** A site's errata ledger. */
export interface ErrataLedger {
  readonly about: string
  readonly sources: readonly ErrataSource[]
  readonly entries: readonly ErrataEntry[]
}

/** The corrections for one entity, newest errata first, each with its source. */
export function errataFor(
  ledger: ErrataLedger,
  collection: string,
  slug: string
): { entry: ErrataEntry; source: ErrataSource }[] {
  return ledger.entries
    .filter(entry => entry.collection === collection && entry.slug === slug)
    .flatMap(entry => {
      const source = ledger.sources.find(s => s.id === entry.errata)
      return source ? [{ entry, source }] : []
    })
    .sort((a, b) => b.source.date.localeCompare(a.source.date))
}

/**
 * Entries whose errata source or entity does not exist. `exists` answers whether a collection
 * holds a slug.
 */
export function brokenErrata(
  ledger: ErrataLedger,
  exists: (collection: string, slug: string) => boolean
): string[] {
  const ids = new Set(ledger.sources.map(source => source.id))
  const broken: string[] = []
  for (const entry of ledger.entries) {
    if (!ids.has(entry.errata)) broken.push(`${entry.errata} (no such errata source)`)
    if (!exists(entry.collection, entry.slug)) {
      broken.push(`${entry.errata} -> ${entry.collection}/${entry.slug}`)
    }
  }
  return broken
}
