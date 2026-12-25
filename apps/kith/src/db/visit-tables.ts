import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/**
 * Retired: nothing writes or reads it; the daily prune empties it, then it can be dropped.
 *
 * How many times each public page was opened, per day, signed in or not.
 * Jrvs, 2026-12-09: "how many visits". A count and nothing else: no cookie,
 * no IP, no person, so it can't follow anybody. Counted only for pages the
 * viewer may see, so nobody can fill it with made-up pages; kept 90 days.
 */
export const pageViews = sqliteTable(
  'page_views',
  {
    /** UTC day, as `YYYY-MM-DD`. */
    day: text('day').notNull(),
    /** `front`, `campaign:<id>`, `game:<id>` (a board game) or `game-day:<id>`, as funnel_events names them. */
    target: text('target').notNull(),
    signedIn: integer('signed_in').notNull(),
    n: integer('n').notNull().default(0)
  },
  t => [primaryKey({ columns: [t.day, t.target, t.signedIn] })]
)
