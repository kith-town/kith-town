import { sql } from 'drizzle-orm'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { person } from './people-tables.ts'

const now = sql`(unixepoch())`

/**
 * A circle is one Discord server's space: its tables, its channels, its clock,
 * and the GM who connected it (Jrvs, 2026-12-11: "broadly, one circle = one
 * Discord"). Every campaign and date poll belongs to exactly
 * one. The group Kith was built for is the first circle, made by the migration
 * from the settings that already named its server and its admin.
 *
 * `guild_id` is null until a server is connected, and unique: a server is
 * never two circles. A GM with three servers has three circles.
 */
export const circles = sqliteTable('circles', {
  /** The first circle's id is `kith`; later ones are minted (`src/db/ids.ts`). */
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  /**
   * The GM who connected the server. A Discord id, but not a foreign key: the
   * owner may not have signed in yet, and a circle outlives a deleted account.
   */
  ownerUserId: person('owner_user_id'),
  guildId: text('guild_id').unique(),
  /** Retired: circles once could be for testing. Nothing reads it. */
  staging: integer('staging').notNull().default(0),
  createdAt: integer('created_at').notNull().default(now),
  updatedAt: integer('updated_at').notNull().default(now)
})
