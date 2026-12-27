import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'
import { sessions } from './schema.ts'

/**
 * Tables nothing writes any more, kept because their rows are saved nowhere else (Jrvs, Dec 27
 * 2026). Only the 90-day prune, and deleting, downloading and merging people, name them.
 */
const now = sql`(unixepoch())`

/** The Google Calendar event of each session. */
export const calendarLinks = sqliteTable('calendar_links', {
  sessionId: text('session_id')
    .primaryKey()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  gcalEventId: text('gcal_event_id').notNull().unique(),
  fingerprint: text('fingerprint'),
  written: text('written', { mode: 'json' }).$type<{
    startsAt: number
    endsAt: number
    location: string | null
  }>(),
  syncedAt: integer('synced_at'),
  lastError: text('last_error')
})

/** The steps of signing in and joining, which go to the logs now. The daily prune empties it. */
export const funnelEvents = sqliteTable(
  'funnel_events',
  {
    id: text('id').primaryKey(),
    at: integer('at').notNull().default(now),
    userId: person('user_id').references(() => users.id, { onDelete: 'cascade' }),
    step: text('step').notNull(),
    target: text('target'),
    detail: text('detail')
  },
  t => [index('funnel_events_at_idx').on(t.at), index('funnel_events_user_idx').on(t.userId, t.at)]
)

/** Page views. The daily prune empties it. */
export const pageViews = sqliteTable(
  'page_views',
  {
    day: text('day').notNull(),
    target: text('target').notNull(),
    signedIn: integer('signed_in').notNull(),
    n: integer('n').notNull().default(0)
  },
  t => [primaryKey({ columns: [t.day, t.target, t.signedIn] })]
)
