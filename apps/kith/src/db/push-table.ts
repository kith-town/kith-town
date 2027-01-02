import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'

/**
 * The browsers somebody asked to be notified in (`src/notify/push-devices.ts`), each at the address
 * its own push service gave it. Whoever has the address and keys can't notify it without Kith's
 * signing key too, but they stay out of every answer. Beside `schema.ts`, not in it, as
 * `block-table.ts` is.
 */
export const pushDevices = sqliteTable(
  'push_devices',
  {
    endpoint: text('endpoint').primaryKey(),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** What a notification is encrypted with, so its push service can't read it. */
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: integer('created_at').notNull().default(sql`(unixepoch())`)
  },
  t => [index('push_devices_by_user').on(t.userId)]
)
