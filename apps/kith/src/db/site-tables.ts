import { sql } from 'drizzle-orm'
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'

/** What passes between Kith and the game sites about a campaign. `schema.ts` hands these on with the rest. */
export const GAME_SITES = ['salvageunion', 'duality-town'] as const
const site = () => text('site', { enum: GAME_SITES }).notNull()

/**
 * What each game site was last told of a campaign Kith hides or shows
 * (`src/site-shown.ts`): kept while the site still hides it, or hasn't answered.
 * Not a foreign key: a campaign gone from Kith while hidden is shown there again.
 */
export const siteShown = sqliteTable(
  'site_shown',
  {
    campaignId: text('campaign_id').notNull(),
    site: site(),
    /** 1 told to hide it, 0 to show it. */
    hidden: integer('hidden').notNull(),
    triedAt: integer('tried_at').notNull(),
    /** Whether the site has answered that. */
    answered: integer('answered').notNull().default(0)
  },
  t => [primaryKey({ columns: [t.campaignId, t.site] })]
)

/**
 * A campaign deleted on its game site whose table here has met or has a date:
 * its GM is asked, in their Inbox, whether to conclude it (`src/site-gone.ts`).
 */
export const siteGone = sqliteTable('site_gone', {
  campaignId: text('campaign_id').primaryKey(),
  site: site(),
  goneAt: integer('gone_at').notNull().default(sql`(unixepoch())`)
})

/**
 * A campaign being made on a game site just now (`src/site-making.ts`), so it is made on no
 * other meanwhile. Gone once the site has answered; one that never did counts for two minutes.
 */
export const siteMaking = sqliteTable('site_making', {
  campaignId: text('campaign_id').primaryKey(),
  site: site(),
  startedAt: integer('started_at').notNull()
})

/** A campaign's new name each game site is still to be told (`src/site-changed.ts`); gone once it answers. */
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

/** A campaign whose stop sign went up or came down, and each game site still to be told (`src/hub/stop-now.ts`); gone once it answers. */
export const siteStops = sqliteTable(
  'site_stops',
  {
    campaignId: text('campaign_id').notNull(),
    site: site(),
    triedAt: integer('tried_at').notNull(),
    /** Counts each change, so an answer about an older one leaves the row. */
    asks: integer('asks').notNull()
  },
  t => [primaryKey({ columns: [t.campaignId, t.site] })]
)

/**
 * When somebody last asked for their place at a campaign, by its invite or its sign-up,
 * or whoever runs it put them there: a game site they left since does not seat them
 * again for it (`src/campaigns/seat-asks.ts`). None for a place nobody chose, or one
 * from before this was kept. Its campaign is no foreign key: whatever deletes one
 * deletes these too (`src/site-gone.ts`).
 */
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

/**
 * The game sites that seat somebody because Kith does: written before the site is
 * asked, and gone once it has taken them off, or says it won't have them.
 */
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
