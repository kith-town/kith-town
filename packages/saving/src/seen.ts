/**
 * Which of an item's GM edits its player has not been told of yet. What they have seen is kept in
 * this browser, so another device of theirs says it once too.
 */

/** With nothing kept here for an item, how far back an edit is still news. */
const NEWS_MS = 30 * 24 * 60 * 60_000

/** When the newest edit seen of each item was made, by the item's id. */
function seenHere(key: string): Record<string, number> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return typeof kept === 'object' && kept !== null ? (kept as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/** Those of `edits` (a log's rows, `readGmEdits`) made since the player last saw any. */
export function unseenGmEdits<Edit extends { readonly ts: number }>(
  key: string,
  id: string,
  edits: readonly Edit[],
  now: number = Date.now()
): Edit[] {
  const seen = seenHere(key)[id] ?? now - NEWS_MS
  return edits.filter(edit => edit.ts > seen)
}

/** Fired on `window` as some are seen, for a count of them elsewhere on the page (`<st-waiting>`). */
export const GM_EDITS_SEEN = 'st-gm-edits-seen'

/** They have seen these: none of them is news again in this browser. */
export function sawGmEdits(
  key: string,
  id: string,
  edits: readonly { readonly ts: number }[]
): void {
  const seen = seenHere(key)
  const newest = Math.max(seen[id] ?? 0, ...edits.map(edit => edit.ts))
  if (newest === seen[id] || newest === 0) return
  try {
    localStorage.setItem(key, JSON.stringify({ ...seen, [id]: newest }))
  } catch {
    // A full or blocked store: it is said again next time.
    return
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(GM_EDITS_SEEN))
}
