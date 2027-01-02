import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { person } from './people-tables.ts'
import { campaigns, users } from './schema.ts'

/**
 * A concluded campaign and the one a GM of it made to play again with its group
 * (`src/campaigns/again.ts`). One for each GM: pressed twice, it makes one.
 */
export const playedAgain = sqliteTable(
  'played_again',
  {
    fromId: text('from_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    /** Null once they delete their account: what it followed still stands for the rest. */
    madeBy: person('made_by').references(() => users.id, { onDelete: 'set null' }),
    campaignId: text('campaign_id')
      .primaryKey()
      .references(() => campaigns.id, { onDelete: 'cascade' })
  },
  t => [uniqueIndex('played_again_once').on(t.fromId, t.madeBy)]
)

/**
 * Somebody a campaign's GM invited by name, until they join or the campaign is over. It holds no
 * seat. `declinedAt` is when they said not this time, which its GM is shown.
 */
export const namedInvites = sqliteTable(
  'named_invites',
  {
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** What they are in it once they join: a GM only where they were shown as one to whoever asked. */
    role: text('role', { enum: ['gm', 'player'] }).notNull(),
    invitedAt: integer('invited_at').notNull(),
    declinedAt: integer('declined_at')
  },
  t => [primaryKey({ columns: [t.campaignId, t.userId] }), index('named_invites_user').on(t.userId)]
)
