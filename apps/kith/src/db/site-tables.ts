import { sql } from 'drizzle-orm'
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/** What passes between Kith and the game sites about a campaign. `schema.ts` hands these on with the rest. */
export const GAME_SITES = ['salvageunion', 'duality-town'] as const
export const site = () => text('site', { enum: GAME_SITES }).notNull()

/**
 * A campaign deleted on its game site whose table here has met or has a date:
 * its GM is asked, in their Inbox, whether to conclude it (`src/sites/gone.ts`).
 */
export const siteGone = sqliteTable('site_gone', {
  campaignId: text('campaign_id').primaryKey(),
  site: site(),
  goneAt: integer('gone_at').notNull().default(sql`(unixepoch())`)
})

/**
 * A campaign being made on a game site just now (`src/sites/making.ts`), so it is made on no
 * other meanwhile. Gone once the site has answered; one that never did counts for two minutes.
 */
export const siteMaking = sqliteTable('site_making', {
  campaignId: text('campaign_id').primaryKey(),
  site: site(),
  startedAt: integer('started_at').notNull()
})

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
