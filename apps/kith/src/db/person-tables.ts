import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'

/** What somebody made or sent that belongs to no campaign. `schema.ts` hands these on with the rest. */
const now = sql`(unixepoch())`

/**
 * A person's API tokens, for `api.kith.town/v1` (phase 13): each one is that
 * person, to any program they hand it to, through the token door's reads and
 * player answers only (`src/api/doors.ts`). Kith keeps a token's SHA-256, never
 * the token: it is shown once, when it is made. Revoking one deletes its row.
 */
export const apiTokens = sqliteTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** What its holder called it, to tell their tokens apart. */
    name: text('name').notNull(),
    /** Hex SHA-256 of the whole token. */
    hash: text('hash').notNull().unique(),
    createdAt: integer('created_at').notNull().default(now),
    /** Unix seconds, to the hour: when it last let somebody in. */
    lastUsedAt: integer('last_used_at')
  },
  t => [index('api_tokens_user').on(t.userId)]
)

/**
 * Suggest-or-report notes waiting to be emailed
 * (`@kithtown/worker/feedback`, src/feedback.ts). The kit's desk reads and
 * writes it in raw SQL, so its columns are the kit's `FEEDBACK_SQL`, name for
 * name. `sender` is a Discord id, kept for the five-a-day limit alone; the text
 * goes once sent (`issue` is then set) and the row a day later.
 */
export const feedback = sqliteTable(
  'feedback',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sender: person('sender').notNull(),
    source: text('source').notNull(),
    kind: text('kind').notNull(),
    text: text('text'),
    page: text('page'),
    createdAt: integer('created_at').notNull(),
    issue: integer('issue'),
    attempts: integer('attempts').notNull().default(0),
    filingSince: integer('filing_since')
  },
  t => [
    index('feedback_by_sender').on(t.sender, t.createdAt),
    index('feedback_by_created').on(t.createdAt)
  ]
)
