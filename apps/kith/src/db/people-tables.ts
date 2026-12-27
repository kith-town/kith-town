import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { DiscordId, PersonId } from '../people.ts'

/** People, and what they were known by before. `schema.ts` hands these on with the rest. */
const now = sql`(unixepoch())`

/** A column holding a person: `users.id`. */
export const person = <T extends string>(column: T) => text(column).$type<PersonId>()

/**
 * A person. `id` is Kith's own name for them, what every other table keys them
 * by. Its column is `discord_id` too until the release before stops reading
 * that, so nothing here writes `id` through drizzle: `newUser` (`users.ts`) does.
 * `discordId` is the Discord account they sign in with or attached, null for
 * somebody without one, and only that is ever said to Discord. Names are a
 * cache, never a source of truth.
 */
const userColumns = {
  id: person('person_id').primaryKey(),
  discordId: text('discord_user_id').$type<DiscordId>().unique(),
  username: text('username'),
  globalName: text('global_name'),
  /** Unguessable; the only credential an ICS subscriber can present. */
  feedToken: text('feed_token').notNull().unique(),
  /** open | closed — learned from error 50007, then treated as permanent. */
  dmState: text('dm_state', { enum: ['unknown', 'open', 'closed'] })
    .notNull()
    .default('unknown'),
  /**
   * Whether the bot may DM them about tables they play at (a table's
   * reminder, date poll and recap): 1 when its GM turns those on, 0 never, 2
   * whether or not a GM does, with its changes too (`src/notify/dm-choice.ts`).
   * A survey of theirs still reaches them.
   */
  botDms: integer('bot_dms').notNull().default(1),
  /**
   * Whether Kith emails them a table's attendance reminders, at the address
   * they sign in with (`src/notify/email-reminders.ts`). 0 unless they turned
   * it on on Account (Jrvs, 16 Dec: off by default).
   */
  emailReminders: integer('email_reminders').notNull().default(0),
  /** The IANA zone they chose to see times in; null for wherever their browser is. */
  timezone: text('timezone'),
  /**
   * The zone their browser last kept, for the times in a reminder email. Kept
   * only while they have email reminders on and have chosen none.
   */
  emailTimezone: text('email_timezone'),
  /**
   * Whether Discord says this account is a bot: 1 or 0 once asked, null until
   * then (`src/campaigns/ghosts.ts`). A bot put on a roster is made a ghost there.
   */
  bot: integer('bot'),
  /** Discord's avatar hash, a cache like the names. Null is Discord's default avatar. */
  avatar: text('avatar'),
  /** Unix seconds they deleted their account: switched off, nothing erased (`src/privacy/switch-off.ts`). */
  offAt: integer('off_at'),
  createdAt: integer('created_at').notNull().default(now),
  updatedAt: integer('updated_at').notNull().default(now)
}
export const users = sqliteTable('users', userColumns)

/** `users` for a test to write: drizzle can't write `id` by the new name while it has two. */
export const usersToWrite = sqliteTable('users', {
  ...userColumns,
  id: person('discord_id').primaryKey()
})

/**
 * Ids people had before: merged into another (`src/people-move.ts`), or
 * converted to a permanent one (#360). A job, or a button on a Discord post,
 * that names an old one still finds them (`currentPerson`).
 */
export const personIds = sqliteTable(
  'person_ids',
  {
    oldId: text('old_id').primaryKey(),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' })
  },
  t => [index('person_ids_by_user').on(t.userId)]
)

/**
 * Feed tokens kept after a merge (`src/people-move.ts`): somebody who signed
 * up by email and later merged into who Kith knew their Discord as keeps the
 * calendar links they had, answering for the one person now. A rotate on
 * Account stops these with the rest.
 */
export const feedAliases = sqliteTable(
  'feed_aliases',
  {
    token: text('token').primaryKey(),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull().default(now)
  },
  t => [index('feed_aliases_by_user').on(t.userId)]
)
