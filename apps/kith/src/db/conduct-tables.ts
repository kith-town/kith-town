import { sql } from 'drizzle-orm'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'
import { campaigns } from './schema.ts'

/**
 * Codes of conduct (`src/hub/conduct.ts`), in Markdown: a person's own, shown
 * on every campaign they GM, and one a campaign has for itself. No row is none.
 *
 * Beside `schema.ts`, not in it: one names a table there, and `schema.ts` is full.
 */
const now = sql`(unixepoch())`

export const personConduct = sqliteTable('person_conduct', {
  userId: person('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  updatedAt: integer('updated_at').notNull().default(now)
})

export const campaignConduct = sqliteTable('campaign_conduct', {
  campaignId: text('campaign_id')
    .primaryKey()
    .references(() => campaigns.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  updatedAt: integer('updated_at').notNull().default(now)
})
