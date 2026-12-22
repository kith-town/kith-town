import { sql } from 'drizzle-orm'
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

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
