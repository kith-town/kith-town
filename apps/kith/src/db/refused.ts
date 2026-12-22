/**
 * Whether a batch was refused by a constraint on one of these columns
 * (`sessions.ends_at`). A write that puts null in a column that takes none, when
 * something it read has changed, takes its whole batch back with it. Drizzle and
 * D1 each wrap SQLite's own words.
 */
export function refusedOn(error: unknown, ...columns: string[]): boolean {
  for (let e: unknown = error, depth = 0; e instanceof Error && depth < 5; e = e.cause, depth++) {
    const at = /constraint failed: ([\w.]+)/.exec(e.message)?.[1]
    if (at && columns.includes(at)) return true
  }
  return false
}
