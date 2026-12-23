import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { person } from './people-tables.ts'
import { sessions, users } from './schema.ts'

/**
 * A session that has changed when or where it is, been called off or gone back on, until each person
 * it is for has read so (`src/sessions/unread-news.ts`). However it ends up, even
 * as it was: they may have seen what it said in between.
 *
 * Beside `schema.ts`, not in it: it names tables there, and `schema.ts` is full.
 */
export const unreadNews = sqliteTable(
  'unread_news',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** When it was, before what they haven't read. */
    startsAt: integer('starts_at').notNull(),
    /** Whether it was off, before or since. */
    off: integer('off').notNull(),
    /** Whether it has had another start, length or place since. */
    moved: integer('moved').notNull(),
    resized: integer('resized').notNull(),
    placed: integer('placed').notNull(),
    /** When the latest of it happened. */
    at: integer('at').notNull()
  },
  t => [primaryKey({ columns: [t.sessionId, t.userId] }), index('unread_news_user').on(t.userId)]
)
