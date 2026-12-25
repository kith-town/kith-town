import { sql } from 'drizzle-orm'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { AwayDates } from '../availability/fits.ts'
import { person, users } from './people-tables.ts'

/**
 * When somebody can play, as they said it on Account (`src/availability/kept.ts`). No row is
 * nothing said. Beside `schema.ts`, not in it, as `conduct-tables.ts` is.
 */
export const personAvailability = sqliteTable('person_availability', {
  userId: person('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** The days of the week they can usually play, 0 for Sunday. Empty is not said. */
  days: text('days', { mode: 'json' }).$type<number[]>().notNull().default([]),
  away: text('away', { mode: 'json' }).$type<AwayDates[]>().notNull().default([]),
  /** The zone their days were said in, used unless they chose one on Account. */
  timezone: text('timezone').notNull(),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch())`)
})
