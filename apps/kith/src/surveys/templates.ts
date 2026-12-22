import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { checkSurvey, type SurveyInput } from './index.ts'

/**
 * What a survey can start from (Jrvs, Dec 22): Kith's own templates, here in
 * code, and the ones people save for themselves. Neither is ever sent by
 * itself: a GM picks one on a campaign's Surveys tab, changes what they like,
 * and sends it. Kith's own can't be changed, only copied.
 */
export interface SurveyTemplate extends SurveyInput {
  id: string
  /** Kith's own: there for everybody, changed by nobody. */
  builtIn: boolean
}

export const MAX_TEMPLATES = 50

const text = (prompt: string) => ({ prompt, kind: 'text' as const })
const choice = (prompt: string, choices: string[]) => ({ prompt, kind: 'choice' as const, choices })

/**
 * Kith's own words, for any game. It stays under `MAX_QUESTIONS`, so a copy has
 * room for a GM's own questions. Never paste in a published checklist or a
 * rulebook's text.
 */
const SESSION_ZERO: SurveyTemplate = {
  id: 'session-zero',
  builtIn: true,
  title: 'Session Zero Checklist',
  questions: [
    choice('How much have you played tabletop roleplaying games?', [
      'This is my first time',
      'A few sessions',
      'A campaign or two',
      'Lots, over many years'
    ]),
    text('What are you most hoping for from this campaign?'),
    choice('Which part of play do you look forward to most?', [
      'Fights and danger',
      'Talking in character',
      'Exploring the world',
      'Mysteries, puzzles and plans',
      'A bit of everything'
    ]),
    choice('What tone would you enjoy most?', [
      'Light and funny',
      'Adventurous and hopeful',
      'Serious, with room for jokes',
      'Dark and tense',
      'Happy with any of these'
    ]),
    choice('How should the story be led?', [
      'A main plot we follow',
      'An open world where we pick the way',
      'Some of both',
      'No preference'
    ]),
    choice('How closely should we stick to the rules?', [
      'By the book',
      'Mostly, but keep things moving',
      'Loosely, the story comes first',
      'I’m still learning them'
    ]),
    choice('How do you feel about your character dying?', [
      'If the dice say so, so be it',
      'Only at a big moment',
      'Only if I agree to it',
      'I’d rather it was off the cards'
    ]),
    choice('How do you feel about characters working against each other?', [
      'Fine, secrets and fights included',
      'Secrets and arguments, but no fighting',
      'Only if both players agree first',
      'I’d rather we were always on the same side'
    ]),
    text(
      'Which subjects should never come up in this game? You don’t need to say why, and you can add more at any time.'
    ),
    text('Which subjects are all right in the story, as long as they happen out of view?'),
    choice('If a scene gets uncomfortable for you, what would help most?', [
      'Stop, and talk it over together',
      'Skip ahead, no questions asked',
      'A break, and a private word with the GM',
      'I’ll say what I need at the time'
    ]),
    text('Do you have a character in mind? A sentence is plenty, and so is “not yet”.'),
    text(
      'Which days and times can you usually play, and for how long? Include any dates you already know you’ll miss.'
    ),
    choice('When somebody can’t make a session, what should we do?', [
      'Play without them',
      'Play if only one person is missing',
      'Find another date',
      'Leave it to the GM'
    ]),
    text(
      'What makes a session run well for you? Think of breaks, food, phones, cameras and chat between sessions.'
    ),
    text('Is there anything that would make it easier for you to take part?'),
    text('Anything else you’d like to tell or ask the GM?')
  ]
}

export const BUILT_IN: readonly SurveyTemplate[] = [SESSION_ZERO]

type Row = typeof schema.surveyTemplates.$inferSelect
const templateOf = (row: Row): SurveyTemplate => ({
  id: row.id,
  title: row.title,
  questions: row.questions,
  builtIn: false
})

/** What somebody can start a survey from: Kith's own, then theirs by title. */
export async function templatesFor(env: Env, userId: PersonId): Promise<SurveyTemplate[]> {
  const rows = await db(env)
    .select()
    .from(schema.surveyTemplates)
    .where(eq(schema.surveyTemplates.userId, userId))
    .all()
  return [
    ...BUILT_IN,
    ...rows.map(templateOf).sort((a, b) => a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1))
  ]
}

/** Keep a new template of theirs. Undefined once they have `MAX_TEMPLATES`. */
export async function saveTemplate(
  env: Env,
  userId: PersonId,
  input: SurveyInput
): Promise<SurveyTemplate | undefined> {
  const kept = checkSurvey(input)
  const d = db(env)
  if (
    (await d.$count(schema.surveyTemplates, eq(schema.surveyTemplates.userId, userId))) >=
    MAX_TEMPLATES
  )
    return undefined
  const row = await d
    .insert(schema.surveyTemplates)
    .values({ id: crypto.randomUUID(), userId, ...kept })
    .returning()
    .get()
  return templateOf(row)
}

/** Change a template of theirs. Undefined when it isn't one. */
export async function changeTemplate(
  env: Env,
  userId: PersonId,
  id: string,
  input: SurveyInput
): Promise<SurveyTemplate | undefined> {
  const row = await db(env)
    .update(schema.surveyTemplates)
    .set({ ...checkSurvey(input), updatedAt: Math.floor(Date.now() / 1000) })
    .where(and(eq(schema.surveyTemplates.id, id), eq(schema.surveyTemplates.userId, userId)))
    .returning()
    .get()
  return row && templateOf(row)
}

/** Delete a template of theirs. False when it isn't one. Surveys sent from it stay. */
export async function deleteTemplate(env: Env, userId: PersonId, id: string): Promise<boolean> {
  const gone = await db(env)
    .delete(schema.surveyTemplates)
    .where(and(eq(schema.surveyTemplates.id, id), eq(schema.surveyTemplates.userId, userId)))
    .returning({ id: schema.surveyTemplates.id })
  return gone.length > 0
}
