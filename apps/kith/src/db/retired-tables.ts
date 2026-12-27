import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core'
import { HUB_TARGETS, VISIBILITY } from './hub-tables.ts'
import { person, users } from './people-tables.ts'
import { circles } from './circle-table.ts'
import { sessions } from './schema.ts'
import { site } from './site-tables.ts'

/**
 * Tables nothing uses. `funnel_events`, `page_views` and `calendar_links` stay: their rows are saved
 * nowhere else. Only the 90-day prune, and deleting, downloading and merging people, name them.
 * Migration 0087 emptied the others. The next one drops those, once a release without them is on
 * kith.town, with the columns that point at
 * `./retired-games.ts`, gone from `schema.ts` already. Until then `drizzle-kit generate` puts those
 * drops in any migration: take them out by hand. `date_polls.game_id` is in a foreign key of the
 * table itself, so SQLite won't drop it, and the rebuild drizzle-kit writes instead would take
 * every `poll_dates` and `poll_responses` row with it (docs/GOTCHAS.md).
 */
const now = sql`(unixepoch())`

/** The pages campaigns had before their wiki, which copied them. */
export const pages = sqliteTable(
  'pages',
  {
    targetType: text('target_type', { enum: HUB_TARGETS }).notNull(),
    targetId: text('target_id').notNull(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    visibility: text('visibility', { enum: VISIBILITY }).notNull().default('members'),
    updatedBy: person('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now)
  },
  t => [
    primaryKey({ columns: [t.targetType, t.targetId, t.slug] }),
    check('pages_target_ck', sql`${t.targetType} IN ('campaign', 'game_day')`)
  ]
)

/** API tokens for `api.kith.town`. */
export const apiTokens = sqliteTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    hash: text('hash').notNull().unique(),
    createdAt: integer('created_at').notNull().default(now),
    lastUsedAt: integer('last_used_at')
  },
  t => [index('api_tokens_user').on(t.userId)]
)

/** Discord usernames typed by people who did not finish signing in. */
export const interestClaims = sqliteTable(
  'interest_claims',
  {
    id: text('id').primaryKey(),
    targetType: text('target_type', { enum: ['campaign_forming', 'game_day'] }).notNull(),
    targetId: text('target_id').notNull(),
    username: text('username').notNull(),
    confirmedBy: person('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
    confirmedAt: integer('confirmed_at'),
    createdAt: integer('created_at').notNull().default(now)
  },
  t => [
    uniqueIndex('interest_claims_once').on(t.targetType, t.targetId, t.username),
    index('interest_claims_username_idx').on(t.username)
  ]
)

/** Who ran a circle beside its owner. */
export const circleOrganisers = sqliteTable(
  'circle_organisers',
  {
    circleId: text('circle_id')
      .notNull()
      .references(() => circles.id, { onDelete: 'cascade' }),
    userId: person('user_id').notNull(),
    addedBy: person('added_by'),
    createdAt: integer('created_at').notNull().default(now)
  },
  t => [primaryKey({ columns: [t.circleId, t.userId] })]
)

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

/** Discord sign-in tokens, blanked by migration 0042. */
export const discordTokens = sqliteTable('discord_tokens', {
  userId: person('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  accessToken: text('access_token').notNull(),
  refreshToken: text('refresh_token').notNull(),
  expiresAt: integer('expires_at').notNull(),
  updatedAt: integer('updated_at').notNull().default(now)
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

/** What each game site was told of a hidden campaign, before it kept a copy. */
export const siteShown = sqliteTable(
  'site_shown',
  {
    campaignId: text('campaign_id').notNull(),
    site: site(),
    hidden: integer('hidden').notNull(),
    triedAt: integer('tried_at').notNull(),
    answered: integer('answered').notNull().default(0)
  },
  t => [primaryKey({ columns: [t.campaignId, t.site] })]
)

/** New names each game site was to be told, before it kept a copy. */
export const siteRenames = sqliteTable(
  'site_renames',
  {
    campaignId: text('campaign_id').notNull(),
    site: site(),
    name: text('name').notNull(),
    triedAt: integer('tried_at').notNull().default(0)
  },
  t => [primaryKey({ columns: [t.campaignId, t.site] })]
)

/** Who asked for a seat, before the game sites kept a copy. */
export const seatAsks = sqliteTable(
  'seat_asks',
  {
    campaignId: text('campaign_id').notNull(),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    askedAt: integer('asked_at').notNull()
  },
  t => [primaryKey({ columns: [t.campaignId, t.userId] })]
)

/** Who each game site seated, before it kept a copy. */
export const siteSeats = sqliteTable(
  'site_seats',
  {
    campaignId: text('campaign_id').notNull(),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    site: site()
  },
  t => [primaryKey({ columns: [t.campaignId, t.userId, t.site] })]
)
