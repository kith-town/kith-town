import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'

/** What Kith keeps of what happened: the steps of joining, and who changed what. `schema.ts` hands these on with the rest. */
const now = sql`(unixepoch())`

/**
 * Who changed what.
 *
 * Written by the domain functions rather than by the console routes, so a change
 * the bot makes is recorded exactly like one a person makes — which is the only
 * way the log can be read as what actually happened rather than as what happened
 * to go through the web.
 *
 * It stores ids and a JSON diff, never a rendered sentence: the question it
 * answers is "who changed this, and to what", and a sentence written today is
 * unreadable after the next rename.
 */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: text('id').primaryKey(),
    /**
     * Null is the clock. The materialiser and the reminders act on nobody's
     * behalf, and saying so is more honest than attributing them to whoever
     * happened to create the campaign.
     */
    actorUserId: person('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** `campaign.start`, `member.remove` — the domain function's own name for it. */
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    /** `{ before, after }`, or whatever the action needs to be legible later. */
    detail: text('detail', { mode: 'json' }),
    createdAt: integer('created_at').notNull().default(now)
  },
  t => [index('audit_target_idx').on(t.targetType, t.targetId, t.createdAt)]
)
