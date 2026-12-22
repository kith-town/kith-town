import { sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { campaigns } from './schema.ts'

/**
 * A campaign's lines and veils: what stays out of its story, or out of view
 * (`src/hub/lines.ts`). Everybody in it reads the list, so a row says nothing
 * of who added it or when: no author, no time, and `WITHOUT ROWID` in the
 * migration, so not even SQLite's own row order gives it away.
 *
 * Beside `schema.ts`, not in it: it names a table there, and `schema.ts` is full.
 */
export const campaignLines = sqliteTable(
  'campaign_lines',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['line', 'veil'] }).notNull(),
    body: text('body').notNull(),
    /** Its words in lower case: one subject is one entry. */
    subject: text('subject').notNull()
  },
  t => [uniqueIndex('campaign_lines_subject').on(t.campaignId, t.subject)]
)
