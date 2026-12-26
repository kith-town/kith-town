import { sql } from 'drizzle-orm'
import { check, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { circles } from './circle-table.ts'
import { VISIBILITY } from './hub-tables.ts'
import { person, users } from './people-tables.ts'

/**
 * Board games and their days, both empty in production and both unused. Apart from
 * the other `./retired-tables.ts` because columns nothing uses still refer to them in the database.
 */
const now = sql`(unixepoch())`

/** The game catalog, never filled in production. */
export const games = sqliteTable(
  'games',
  {
    id: text('id').primaryKey(),
    circleId: text('circle_id').references(() => circles.id),
    name: text('name').notNull(),
    minPlayers: integer('min_players'),
    maxPlayers: integer('max_players'),
    defaultDurationMinutes: integer('default_duration_minutes'),
    category: text('category', { enum: ['ttrpg', 'board'] })
      .notNull()
      .default('ttrpg'),
    summary: text('summary'),
    coverUrl: text('cover_url'),
    staging: integer('staging').notNull().default(0),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now)
  },
  t => [
    check(
      'games_players_ck',
      sql`${t.minPlayers} IS NULL OR ${t.maxPlayers} IS NULL
       OR ${t.minPlayers} <= ${t.maxPlayers}`
    )
  ]
)

/** Board game days, never held in production. */
export const gameDays = sqliteTable('game_days', {
  id: text('id').primaryKey(),
  circleId: text('circle_id').references(() => circles.id),
  kind: text('kind', { enum: ['single', 'multi'] })
    .notNull()
    .default('single'),
  startsAt: integer('starts_at').notNull(),
  endsAt: integer('ends_at').notNull(),
  title: text('title'),
  state: text('state', {
    enum: ['PROPOSED', 'SEATING', 'LOCKED', 'PLAYED', 'CANCELLED']
  })
    .notNull()
    .default('PROPOSED'),

  venue: text('venue'),
  hostUserId: person('host_user_id').references(() => users.id, { onDelete: 'set null' }),
  capacity: integer('capacity'),
  gameId: text('game_id').references(() => games.id, { onDelete: 'set null' }),
  waitlistAtLock: integer('waitlist_at_lock'),

  discordChannelId: text('discord_channel_id'),
  discordMessageId: text('discord_message_id'),
  threadId: text('thread_id'),

  visibility: text('visibility', { enum: VISIBILITY }).notNull().default('members'),
  tagline: text('tagline'),
  pitch: text('pitch'),
  heroUrl: text('hero_url'),
  soundUrl: text('sound_url'),

  createdAt: integer('created_at').notNull().default(now),
  updatedAt: integer('updated_at').notNull().default(now)
})
