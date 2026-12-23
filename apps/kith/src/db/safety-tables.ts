import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'

/** Unix seconds in SQLite, matching how the schema stores every other time. */
const now = sql`(unixepoch())`

/**
 * A game's home base, as the stop sign and the suggestion box name it: a
 * campaign, slugged by its id, or a board game from the catalog, slugged by the
 * game's id (`src/hub/home-base.ts`). Not a foreign key, for the same reason
 * `pages` has none: one column points at two tables.
 */
export const GAME_KINDS = ['campaign', 'board'] as const

/**
 * Somebody pressed the stop sign on a game's home base.
 *
 * A safety tool, like the X-card: pressing it says "stop and check in", and never
 * why. Discord hears of it without a name; the GM
 * alone hears who. Written before anything goes out, and each delivery recorded
 * as it lands, so a retry sends only what is missing.
 */
export const stopSigns = sqliteTable(
  'stop_signs',
  {
    id: text('id').primaryKey(),
    gameKind: text('game_kind', { enum: GAME_KINDS }).notNull(),
    gameId: text('game_id').notNull(),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The GM when it was pressed: only they are shown who did. Null, and nobody ever is. */
    gmUserId: person('gm_user_id').references(() => users.id, { onDelete: 'set null' }),
    /**
     * Pressed by somebody who could see the campaign and wasn't in it. Kept as it
     * was then: a player who leaves the next day was still a player that night.
     */
    visitor: integer('visitor', { mode: 'boolean' }).notNull().default(false),
    /** One too many of a visitor's: it pauses every page, and Discord, the GM and their Inbox don't hear of it. */
    quiet: integer('quiet', { mode: 'boolean' }).notNull().default(false),
    /** Where the alert went. Recorded, then forgotten: messages are send-only. */
    channelId: text('channel_id'),
    discordMessageId: text('discord_message_id'),
    /** The alert called it the X Card, as Duality.town does. Null before one was sent. */
    xCard: integer('x_card', { mode: 'boolean' }),
    emailedAt: integer('emailed_at'),
    /** The last thing that went wrong delivering it, shown on the Inbox item. */
    lastError: text('last_error'),
    createdAt: integer('created_at').notNull().default(now),
    /** When it was taken down; null while it is up (`src/hub/stop-now.ts`). */
    liftedAt: integer('lifted_at')
  },
  t => [
    index('stop_signs_game_idx').on(t.gameKind, t.gameId, t.createdAt),
    // A visitor has one press up at a time, however many are sent at once.
    uniqueIndex('stop_signs_visitor_idx')
      .on(t.gameId, t.userId)
      .where(sql`visitor = 1 AND lifted_at IS NULL`)
  ]
)

/**
 * The suggestion box: a note for the organiser about how a game could be
 * better. Nothing about it goes to Discord.
 *
 * An anonymous suggestion has no author, and nothing else keeps one: no audit
 * row, no log line, and its time is only the day it was left, so a small table
 * can't tell who wrote it from when it arrived.
 */
export const suggestions = sqliteTable(
  'suggestions',
  {
    id: text('id').primaryKey(),
    gameKind: text('game_kind', { enum: GAME_KINDS }).notNull(),
    gameId: text('game_id').notNull(),
    /** Null when it was left anonymously. */
    authorUserId: person('author_user_id').references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    /** When an organiser marked it read. Null while it is new. */
    readAt: integer('read_at'),
    /** Unix seconds; midnight UTC of the day for an anonymous one. */
    createdAt: integer('created_at').notNull()
  },
  t => [index('suggestions_game_idx').on(t.gameKind, t.gameId, t.createdAt)]
)
