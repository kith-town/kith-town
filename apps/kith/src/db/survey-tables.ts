import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { SafetyCredit } from '../safety-credits.ts'
import { person, users } from './people-tables.ts'

/** What a survey asks, and the templates people keep. `schema.ts` hands these on with the rest. */
const now = sql`(unixepoch())`

/** One question of a survey: answered in words, or by picking one of its choices. */
export interface SurveyQuestion {
  id: string
  prompt: string
  kind: 'text' | 'choice'
  /** A choice question's options, in order. */
  choices?: string[]
  /** Whose tools it uses, credited at the survey’s foot. It stays with the question in every copy. */
  credits?: SafetyCredit[]
}

/**
 * Somebody's own survey templates (Jrvs, Dec 22), for any campaign they run.
 * Kith's own are code (`src/surveys/templates.ts`). A survey sent from one is a
 * copy: changing or deleting the template never touches it.
 */
export const surveyTemplates = sqliteTable(
  'survey_templates',
  {
    id: text('id').primaryKey(),
    userId: person('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    questions: text('questions', { mode: 'json' }).$type<SurveyQuestion[]>().notNull(),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now)
  },
  t => [index('survey_templates_by_user').on(t.userId)]
)
