import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'

/** What Kith keeps of what happened: the steps of joining, and who changed what. `schema.ts` hands these on with the rest. */
const now = sql`(unixepoch())`

/**
 * The way in, step by step: sign-in started, finished or abandoned; a signup
 * made; somebody let into the server, arrived, given their game's role; a
 * typed name left and confirmed. Jrvs, 2026-12-09: "make sure we have
 * observability" on signing up and signing in, so it's plain where people get
 * stuck. Retired: the steps go to the Worker's
 * logs (`src/obs/funnel.ts`), and the daily prune empties this; then it can be dropped.
 *
 * Not the audit log: that is what people decided. This is what happened to
 * somebody on their way in, including the things that went wrong.
 */
export const funnelEvents = sqliteTable(
  'funnel_events',
  {
    id: text('id').primaryKey(),
    at: integer('at').notNull().default(now),
    /** Null before Kith knows who it is (a sign-in started, a typed name). */
    userId: person('user_id').references(() => users.id, { onDelete: 'cascade' }),
    step: text('step').notNull(),
    /** What it was about, as `campaign:<id>` or `game-day:<id>`, when it was about one. */
    target: text('target'),
    /** Anything else worth reading later, e.g. why it failed. */
    detail: text('detail')
  },
  t => [index('funnel_events_at_idx').on(t.at), index('funnel_events_user_idx').on(t.userId, t.at)]
)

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
