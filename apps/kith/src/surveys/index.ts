import type { PersonId } from '../people.ts'
import { and, desc, eq, getTableColumns, inArray, isNull, ne } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import type { SurveyQuestion } from '../db/schema.ts'
import { circleOf } from '../circles/index.ts'
import { dmOnce } from '../discord/admin-dm.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { CURRENT_ORIGIN } from '../http/legacy-host.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { placesAt, placesOf } from '../campaigns/claims.ts'
import { notGhost } from '../campaigns/ghosts.ts'
import type { SafetyCredit } from '../safety-credits.ts'

/**
 * Private surveys (phase 11, Jrvs 2026-12-12): whoever runs a table asks its
 * players questions, like a session zero doc. Each player gets it in their
 * Inbox and by DM, answers privately, and only whoever runs the table reads
 * the answers. Nothing about a survey reaches a channel or a public page.
 *
 * Who answers is the table's players as they are now: somebody who joins the
 * roster later sees an open survey too, and somebody who leaves it stops seeing it.
 * A test table's survey (`staging`) DMs nobody and waits in no Inbox, and a
 * concluded table's waits in none either.
 */
export const SURVEY_DM_JOB = 'survey.dm'
export const MAX_QUESTIONS = 20
export const MAX_CHOICES = 12
export const MAX_ANSWER = 2000

export class InvalidSurvey extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidSurvey'
  }
}

export interface SurveyInput {
  title: string
  questions: {
    prompt: string
    kind: 'text' | 'choice'
    choices?: string[] | undefined
    credits?: SafetyCredit[] | undefined
  }[]
}

/** The players a survey asks, now: the table's `player` rows, and whoever has a place while it gets ready. */
export async function playersOf(env: Env, campaignId: string): Promise<string[]> {
  const rows = await db(env)
    .select({ userId: schema.campaignMembers.userId })
    .from(schema.campaignMembers)
    .where(
      and(
        eq(schema.campaignMembers.campaignId, campaignId),
        eq(schema.campaignMembers.role, 'player'),
        notGhost
      )
    )
    .all()
  // Signed up counts before the campaign has its roster: a Session 0 survey is for them too.
  const places = await placesAt(env, [campaignId])
  return [...rows.map(r => r.userId), ...places.map(place => place.userId)]
}

/** A survey's title and questions as they are kept, or why they can't be. */
export function checkSurvey(input: SurveyInput): { title: string; questions: SurveyQuestion[] } {
  const title = input.title.trim()
  if (!title) throw new InvalidSurvey('A survey needs a title.')
  return { title, questions: questionsOf(input) }
}

function questionsOf(input: SurveyInput): SurveyQuestion[] {
  if (input.questions.length === 0) throw new InvalidSurvey('A survey needs a question.')
  if (input.questions.length > MAX_QUESTIONS)
    throw new InvalidSurvey(`A survey has at most ${MAX_QUESTIONS} questions.`)
  return input.questions.map((q, i) => {
    const prompt = q.prompt.trim()
    if (!prompt) throw new InvalidSurvey(`Question ${i + 1} has no words.`)
    const credits = q.credits?.length ? { credits: [...new Set(q.credits)] } : {}
    if (q.kind === 'text') return { id: `q${i + 1}`, prompt, kind: 'text', ...credits }
    const choices = (q.choices ?? []).map(c => c.trim()).filter(Boolean)
    if (choices.length < 2) throw new InvalidSurvey(`Question ${i + 1} needs at least two choices.`)
    if (choices.length > MAX_CHOICES)
      throw new InvalidSurvey(`Question ${i + 1} has more than ${MAX_CHOICES} choices.`)
    if (new Set(choices).size !== choices.length)
      throw new InvalidSurvey(`Question ${i + 1} names a choice twice.`)
    return { id: `q${i + 1}`, prompt, kind: 'choice', choices, ...credits }
  })
}

/** Send a survey to a table's players: written, audited, and its DMs armed, together. */
export async function createSurvey(
  env: Env,
  campaign: { id: string; circleId: string | null },
  input: SurveyInput,
  actor: PersonId
): Promise<string> {
  const { title, questions } = checkSurvey(input)
  const id = crypto.randomUUID()
  const circleId = circleOf(campaign)
  const d = db(env)
  await d.batch([
    d
      .insert(schema.surveys)
      .values({ id, circleId, campaignId: campaign.id, title, questions, createdBy: actor }),
    rearmStatement(d, [
      {
        id: `${SURVEY_DM_JOB}:${id}`,
        kind: SURVEY_DM_JOB,
        payload: { surveyId: id },
        runAt: Math.floor(Date.now() / 1000)
      }
    ]),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'survey.send',
      targetType: 'campaign',
      targetId: campaign.id,
      detail: { surveyId: id, title, questions: questions.length }
    })
  ])
  return id
}

/** Close a survey to answers. Its answers stay. False when it was closed already. */
export async function closeSurvey(env: Env, surveyId: string, actor: PersonId): Promise<boolean> {
  const d = db(env)
  const survey = await d.select().from(schema.surveys).where(eq(schema.surveys.id, surveyId)).get()
  if (!survey || survey.closedAt !== null) return false
  await d.batch([
    d
      .update(schema.surveys)
      .set({ closedAt: Math.floor(Date.now() / 1000) })
      .where(and(eq(schema.surveys.id, surveyId), isNull(schema.surveys.closedAt))),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'survey.close',
      targetType: 'campaign',
      targetId: survey.campaignId,
      detail: { surveyId }
    })
  ])
  return true
}

export type SurveyRow = typeof schema.surveys.$inferSelect

/** A table's surveys, newest first, with every answer: for whoever runs it. */
export async function surveysOf(env: Env, campaignId: string) {
  const d = db(env)
  const rows = await d
    .select()
    .from(schema.surveys)
    .where(eq(schema.surveys.campaignId, campaignId))
    .orderBy(desc(schema.surveys.createdAt), desc(schema.surveys.id))
    .all()
  if (rows.length === 0) return { surveys: [], players: await playersOf(env, campaignId) }
  const answers = await d
    .select({ answer: schema.surveyAnswers, user: schema.users })
    .from(schema.surveyAnswers)
    .leftJoin(schema.users, eq(schema.surveyAnswers.userId, schema.users.id))
    .where(
      inArray(
        schema.surveyAnswers.surveyId,
        rows.map(r => r.id)
      )
    )
    .orderBy(schema.surveyAnswers.updatedAt)
    .all()
  return {
    surveys: rows.map(survey => ({
      survey,
      answers: answers.filter(a => a.answer.surveyId === survey.id)
    })),
    players: await playersOf(env, campaignId)
  }
}

/** One survey, for a player of its table now, with their own answers. Undefined for anybody else. */
export async function surveyForPlayer(env: Env, surveyId: string, userId: PersonId) {
  const d = db(env)
  const survey = await d
    .select(getTableColumns(schema.surveys))
    .from(schema.surveys)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.surveys.campaignId))
    .where(and(eq(schema.surveys.id, surveyId), isNull(schema.campaigns.offAt)))
    .get()
  if (!survey || !(await playersOf(env, survey.campaignId)).includes(userId)) return undefined
  const mine = await d
    .select()
    .from(schema.surveyAnswers)
    .where(
      and(eq(schema.surveyAnswers.surveyId, surveyId), eq(schema.surveyAnswers.userId, userId))
    )
    .get()
  return { survey, answers: mine?.answers ?? null, answeredAt: mine?.updatedAt ?? null }
}

/**
 * A player's answers, replacing any they gave before. Every question is
 * optional; a choice must be one of its choices. Refused once it is closed.
 */
export async function answerSurvey(
  env: Env,
  survey: SurveyRow,
  userId: PersonId,
  given: Record<string, string>
): Promise<void> {
  if (survey.closedAt !== null) throw new SurveyClosed()
  const answers: Record<string, string> = {}
  for (const [questionId, raw] of Object.entries(given)) {
    const question = survey.questions.find(q => q.id === questionId)
    if (!question) throw new InvalidSurvey('That isn’t one of its questions.')
    const value = raw.trim()
    if (!value) continue
    if (value.length > MAX_ANSWER)
      throw new InvalidSurvey(`An answer is at most ${MAX_ANSWER} characters.`)
    if (question.kind === 'choice' && !question.choices?.includes(value))
      throw new InvalidSurvey(`"${value}" isn’t one of its choices.`)
    answers[questionId] = value
  }
  if (Object.keys(answers).length === 0) throw new InvalidSurvey('Answer at least one question.')
  // Only while it is still open, in the same statement: a close that lands first wins.
  const written = await env.DB.prepare(
    `INSERT INTO survey_answers (survey_id, user_id, answers, updated_at)
     SELECT ?1, ?2, ?3, unixepoch() FROM surveys WHERE id = ?1 AND closed_at IS NULL
     ON CONFLICT (survey_id, user_id) DO UPDATE SET answers = excluded.answers, updated_at = excluded.updated_at`
  )
    .bind(survey.id, userId, JSON.stringify(answers))
    .run()
  if (written.meta.changes === 0) throw new SurveyClosed()
}

/** The survey closed before the answers landed. */
export class SurveyClosed extends Error {
  constructor() {
    super('That survey is closed.')
    this.name = 'SurveyClosed'
  }
}

/**
 * The open surveys waiting on somebody: on a table where they play now, not
 * answered yet. For their Inbox.
 */
export async function surveysWaitingOn(env: Env, userId: PersonId) {
  const d = db(env)
  const seats = await d
    .select({ campaignId: schema.campaignMembers.campaignId })
    .from(schema.campaignMembers)
    .where(
      and(eq(schema.campaignMembers.userId, userId), eq(schema.campaignMembers.role, 'player'))
    )
    .all()
  const places = [...seats, ...(await placesOf(env, userId))]
  if (places.length === 0) return []
  const open = await d
    .select({ survey: schema.surveys, table: schema.campaigns.name })
    .from(schema.surveys)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.surveys.campaignId))
    .where(
      and(
        inArray(
          schema.surveys.campaignId,
          places.map(s => s.campaignId)
        ),
        isNull(schema.surveys.closedAt),
        eq(schema.campaigns.staging, 0),
        isNull(schema.campaigns.offAt),
        ne(schema.campaigns.state, 'CONCLUDED')
      )
    )
    .all()
  if (open.length === 0) return []
  const answered = new Set(
    (
      await d
        .select({ surveyId: schema.surveyAnswers.surveyId })
        .from(schema.surveyAnswers)
        .where(
          and(
            eq(schema.surveyAnswers.userId, userId),
            inArray(
              schema.surveyAnswers.surveyId,
              open.map(o => o.survey.id)
            )
          )
        )
        .all()
    ).map(r => r.surveyId)
  )
  return open.filter(o => !answered.has(o.survey.id))
}

/**
 * DM each player a survey asks, once each (`dmOnce`, one claim per person).
 * A closed DM is fine: the survey waits in their Inbox. A circle with no
 * server has nobody to DM through.
 */
export async function dmSurvey(env: Env, surveyId: string): Promise<void> {
  const d = db(env)
  const row = await d
    .select({
      survey: schema.surveys,
      table: schema.campaigns.name,
      staging: schema.campaigns.staging
    })
    .from(schema.surveys)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.surveys.campaignId))
    .where(and(eq(schema.surveys.id, surveyId), isNull(schema.campaigns.offAt)))
    .get()
  // A test table reaches nobody (AGENTS.md: test games never reach prod).
  if (!row || row.survey.closedAt !== null || row.staging === 1) return
  const link = `${CURRENT_ORIGIN}/surveys/${row.survey.id}`
  let failed: unknown
  for (const to of await playersOf(env, row.survey.campaignId)) {
    // As in `dmPlayers`: one player Discord refuses never keeps it from the rest,
    // and the job's retry reaches only whoever missed it.
    try {
      await dmOnce(env, {
        to,
        targetId: row.survey.id,
        label: `survey-dm:${to}`,
        circleId: row.survey.circleId,
        payload: {
          content: [
            `**${escapeMarkdown(row.table)}: ${escapeMarkdown(row.survey.title)}.** A few questions for you. Only the campaign’s GM and its circle’s GM see your answers.`,
            link
          ].join('\n'),
          components: [],
          allowed_mentions: { parse: [], roles: [] }
        }
      })
    } catch (error) {
      console.error('survey DM failed', row.survey.id, to, error)
      failed ??= error
    }
  }
  if (failed !== undefined) throw failed
}
