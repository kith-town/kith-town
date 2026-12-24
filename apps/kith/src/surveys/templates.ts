import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import type { SafetyCredit } from '../safety-credits.ts'
import { checkSurvey, type SurveyInput } from './index.ts'

/**
 * What a survey can start from (Jrvs, Dec 22): Kith's own templates, here in
 * code, and the ones people save for themselves. Neither is ever sent by
 * itself: a GM picks one on a campaign's Surveys tab, changes what they like,
 * and sends it. Kith's own can't be changed, only copied.
 */
export interface SurveyTemplate extends SurveyInput {
  id: string
  /** Kith's own only: which campaigns it is for. */
  about?: string
  /** Kith's own: there for everybody, changed by nobody. */
  builtIn: boolean
}

export const MAX_TEMPLATES = 50

type Question = SurveyInput['questions'][number]
const text = (prompt: string): Question => ({ prompt, kind: 'text' })
const choice = (prompt: string, choices: string[]): Question => ({
  prompt,
  kind: 'choice',
  choices
})
/** A question that uses somebody's tool, which it credits. */
const from = (question: Question, ...credits: SafetyCredit[]): Question => ({
  ...question,
  credits
})

/** What every campaign has to settle, whatever it plays. */
const AGAINST_EACH_OTHER = choice('How do you feel about characters working against each other?', [
  'Fine, secrets and fights included',
  'Secrets and arguments, but no fighting',
  'Only if both players agree first',
  'I’d rather we were always on the same side'
])
const WHEN = text(
  'Which days and times can you usually play, and for how long? Include any dates you already know you’ll miss.'
)
const ABSENCES = choice('When somebody can’t make a session, what should we do?', [
  'Play without them',
  'Play if only one person is missing',
  'Find another date',
  'Leave it to the GM'
])
const ANYTHING_ELSE = text('Anything else you’d like to tell or ask the GM?')

const LINES = from(
  text(
    'Lines: which subjects should never appear in our game? You don’t need to say why, and you can add more at any time.'
  ),
  'lines-and-veils',
  'safety-toolkit'
)
const VEILS = from(
  text('Veils: which subjects can be part of the world, as long as they stay off screen?'),
  'lines-and-veils',
  'safety-toolkit'
)
const WHEN_STOPPED = [
  'Drop that part of the scene and play on',
  'Take a short break',
  'Stop, and check in with each other',
  'Whatever the person who used it asks for'
]
/** Anybody may step away: Open Door. */
const OPEN_DOOR = from(
  choice(
    'The door is always open: step away, or stop for the day, whenever you need to, no reason needed. If you do, what would you like from us?',
    [
      'Nothing, just play on',
      'A message later, to see how I am',
      'A pause until I’m back',
      'I’ll say at the time'
    ]
  ),
  'open-door',
  'safety-toolkit'
)
/** What was good, and what next: Stars and Wishes. */
const STARS_AND_WISHES = from(
  choice(
    'After a session, how would you like to share a star (something you loved) and a wish (something you hope for next)?',
    [
      'Out loud, before we finish',
      'In writing, in our own time',
      'Privately, with the GM',
      'I’d rather not'
    ]
  ),
  'stars-and-wishes',
  'safety-toolkit'
)

/**
 * Kith's own words, for any game. It stays under `MAX_QUESTIONS`, so a copy has
 * room for a GM's own questions. Never paste in a published checklist or a
 * rulebook's text.
 */
const SESSION_ZERO: SurveyTemplate = {
  id: 'session-zero',
  builtIn: true,
  title: 'Session Zero Checklist',
  about: 'For any game.',
  questions: [
    choice('How much have you played tabletop roleplaying games?', [
      'This is my first time',
      'A few sessions',
      'A campaign or two',
      'Lots, over many years'
    ]),
    from(text('What are you most hoping for from this campaign?'), 'cats'),
    choice('Which part of play do you look forward to most?', [
      'Fights and danger',
      'Talking in character',
      'Exploring the world',
      'Mysteries, puzzles and plans',
      'A bit of everything'
    ]),
    from(
      choice('What tone would you enjoy most?', [
        'Light and funny',
        'Adventurous and hopeful',
        'Serious, with room for jokes',
        'Dark and tense',
        'Happy with any of these'
      ]),
      'cats'
    ),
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
    AGAINST_EACH_OTHER,
    LINES,
    VEILS,
    from(
      choice(
        'Anybody can press the Stop Sign at any time, without saying why. When somebody does, what should we do first?',
        WHEN_STOPPED
      ),
      'x-card',
      'safety-toolkit'
    ),
    OPEN_DOOR,
    text('Do you have a character in mind? A sentence is plenty, and so is “not yet”.'),
    WHEN,
    ABSENCES,
    text(
      'What makes a session run well for you? Think of breaks, food, phones, cameras and chat between sessions.'
    ),
    text('Is there anything that would make it easier for you to take part?'),
    STARS_AND_WISHES,
    ANYTHING_ELSE
  ]
}

/**
 * The same for a Daggerheart campaign (Jrvs, Dec 22): what the CATS method covers
 * (concept, aim, tone, subject), lines and veils, and what that game asks of its
 * players. Our own words, never its rulebook's. The DPCGL keeps its name out of a
 * title and wants "Compatible" beside it anywhere else (§2.5), so `about` says it.
 * Its stop sign is Duality.town's: the X-Card.
 */
const SESSION_ZERO_DUALITY: SurveyTemplate = {
  id: 'session-zero-duality-town',
  builtIn: true,
  title: 'Session Zero Checklist for Duality.town',
  about: 'Daggerheart™ Compatible.',
  questions: [
    choice('How well do you know the game?', [
      'It’s new to me, and so are roleplaying games',
      'I’ve played others, but not this one',
      'I’ve played it a little',
      'Well enough to help somebody else'
    ]),
    from(
      text(
        'What kind of story should we tell? A setting or campaign frame you like, a theme to explore, or a film, book or game it should feel like.'
      ),
      'cats',
      'daggerheart'
    ),
    from(
      choice('What do you most want this campaign to be?', [
        'A long story that grows out of our characters',
        'A big quest with an end in sight',
        'A short run, to try the game out',
        'A relaxed evening with friends',
        'Happy with any of these'
      ]),
      'cats',
      'daggerheart'
    ),
    from(
      text(
        'Which of these tones do you want, and which should we leave out? Heroic, hopeful, funny, cosy, eerie, tragic, romantic, grim.'
      ),
      'cats',
      'daggerheart'
    ),
    from(LINES, 'lines-and-veils', 'safety-toolkit', 'daggerheart'),
    from(VEILS, 'lines-and-veils', 'safety-toolkit', 'daggerheart'),
    from(
      choice('Should prejudice or oppression be part of the story?', [
        'No, leave it out of our world',
        'Only in the background',
        'Yes, handled with care',
        'I’d like to talk about it first'
      ]),
      'cats',
      'daggerheart'
    ),
    from(
      choice(
        'Anybody can use the X-Card (the Stop Sign) at any time, without saying why. When somebody does, what should we do first?',
        WHEN_STOPPED
      ),
      'x-card',
      'safety-toolkit',
      'daggerheart'
    ),
    OPEN_DOOR,
    choice('How much do you want to help make up the world?', [
      'Lots, ask me anything on the spot',
      'Some, if I get time to think',
      'A little, about my own character',
      'I’d rather discover it as we play'
    ]),
    choice(
      'When a character is about to die, their player chooses how it goes. What appeals to you?',
      [
        'One last heroic act',
        'Living on, whatever it costs',
        'Leaving it to the dice',
        'I’d rather it never came to that'
      ]
    ),
    text(
      'Do you have a character in mind? A class, an ancestry, a community or just a feeling will do, and so will “not yet”.'
    ),
    choice('How should our characters know each other when the story opens?', [
      'Old friends or family',
      'A few ties we make up together',
      'Strangers thrown together',
      'No preference'
    ]),
    AGAINST_EACH_OTHER,
    WHEN,
    ABSENCES,
    text(
      'What makes a session run well for you, or easier to take part in? Think of breaks, food, phones, cameras and captions.'
    ),
    STARS_AND_WISHES,
    ANYTHING_ELSE
  ]
}

export const BUILT_IN: readonly SurveyTemplate[] = [SESSION_ZERO, SESSION_ZERO_DUALITY]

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
