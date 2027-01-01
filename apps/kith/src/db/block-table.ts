import { sql } from 'drizzle-orm'
import { check, index, integer, primaryKey, sqliteTable } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'

/**
 * Who blocked whom (`src/hub/blocks.ts`). Private to `userId`. `blockedId` is no foreign key: a
 * block outlives the blocked person's account, as being taken off a campaign does, so it still
 * holds if they come back. Beside `schema.ts`, not in it, as `conduct-tables.ts` is.
 */
export const blocks = sqliteTable(
  'blocks',
  {
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: person('blocked_id').notNull(),
    createdAt: integer('created_at').notNull().default(sql`(unixepoch())`)
  },
  t => [
    primaryKey({ columns: [t.userId, t.blockedId] }),
    index('blocks_by_blocked').on(t.blockedId),
    // Two people merged into one (`src/people-move.ts`) never block themselves.
    check('blocks_not_self', sql`${t.userId} <> ${t.blockedId}`)
  ]
)
