import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { person } from './people-tables.ts'

/** What somebody made or sent that belongs to no campaign. `schema.ts` hands these on with the rest. */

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
