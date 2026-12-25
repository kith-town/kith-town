import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { person, users } from './people-tables.ts'
import { campaigns } from './schema.ts'

/**
 * A campaign's wiki (`src/hub/wiki.ts`): its pages, and every save of each.
 *
 * Beside `schema.ts`, not in it: it names a table there, and `schema.ts` is full.
 */
const now = sql`(unixepoch())`

/** A title a page had before. `gm`: only its GM ever saw it, so it is as secret as a hidden page's. */
export interface OldTitle {
  title: string
  gm: boolean
}

export const wikiPages = sqliteTable(
  'wiki_pages',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    /** Its address, which a new title leaves as it is. */
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    /** Titles it had before, so a link written with one still finds it. */
    oldTitles: text('old_titles', { mode: 'json' }).$type<OldTitle[]>().notNull().default([]),
    /** One of `KINDS` (`src/wiki-words.ts`), or one of the campaign's own, by its name. */
    kind: text('kind').notNull(),
    summary: text('summary').notNull().default(''),
    /** Markdown, with `[[links]]`. Drawn by the site's own renderer, never as raw HTML. */
    body: text('body').notNull().default(''),
    /** The GM's alone: never sent to anybody else. */
    gmNotes: text('gm_notes').notNull().default(''),
    /** `/media/<key>`. */
    pictureUrl: text('picture_url'),
    /** Only its GM knows it is there. */
    hidden: integer('hidden').notNull().default(0),
    /** On a character's page, whose character it is. */
    playerId: person('player_id').references(() => users.id, { onDelete: 'set null' }),
    /** A hash of the sheet that character had, to know them by under a new name, or `NO_CHARACTER`. */
    sheetMark: text('sheet_mark'),
    /** The game site that character was from, so it goes when their account there does. */
    characterSite: text('character_site'),
    /** New with every save of what players read, and of the GM's notes: whoever saves says which they began from. */
    version: text('version').notNull(),
    notesVersion: text('notes_version').notNull(),
    /** Null for a character's page nobody has written on. */
    changedBy: person('changed_by').references(() => users.id, { onDelete: 'set null' }),
    changedAt: integer('changed_at'),
    createdAt: integer('created_at').notNull().default(now)
  },
  t => [uniqueIndex('wiki_pages_slug').on(t.campaignId, t.slug)]
)

/** A page as each save left it. */
export const wikiEdits = sqliteTable(
  'wiki_edits',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    pageId: text('page_id')
      .notNull()
      .references(() => wikiPages.id, { onDelete: 'cascade' }),
    personId: person('person_id').references(() => users.id, { onDelete: 'set null' }),
    /** Saved while the page was hidden, or of the GM's notes alone: for the GM to know of. */
    gmOnly: integer('gm_only').notNull(),
    /** This save changed the GM's notes. */
    notesChanged: integer('notes_changed').notNull().default(0),
    title: text('title').notNull(),
    kind: text('kind').notNull(),
    summary: text('summary').notNull(),
    body: text('body').notNull(),
    gmNotes: text('gm_notes').notNull(),
    pictureUrl: text('picture_url'),
    at: integer('at').notNull().default(now)
  },
  t => [index('wiki_edits_page').on(t.pageId, t.id)]
)
