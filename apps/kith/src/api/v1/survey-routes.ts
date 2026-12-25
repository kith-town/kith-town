import { type PersonId, discordIdIn } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { and, eq, inArray } from 'drizzle-orm'
import { db, schema } from '../../db/index.ts'
import { SAFETY_CREDIT_IDS } from '../../safety-credits.ts'
import { avatarUrl, personFrom } from '../../hub/people.ts'
import {
  InvalidSurvey,
  SurveyClosed,
  MAX_ANSWER,
  MAX_CHOICES,
  MAX_QUESTIONS,
  answerSurvey,
  closeSurvey,
  createSurvey,
  surveyForPlayer,
  surveysOf
} from '../../surveys/index.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { Person, orNull } from './schemas.ts'
import { campaignToRun } from './table-routes.ts'

/**
 * Private surveys (`src/surveys/`): whoever runs a table sends and reads them,
 * on its Surveys tab; each of its players answers their own, from their Inbox
 * or the DM. A player never sees another's answers, and nobody else learns a
 * survey exists: every other asker is told there is no such thing.
 */
const Credits = z
  .array(z.enum(SAFETY_CREDIT_IDS))
  .max(SAFETY_CREDIT_IDS.length)
  .optional()
  .openapi({
    description: 'Whose safety and session zero tools it uses, credited at the survey’s foot.'
  })

export const SurveyQuestion = z
  .object({
    id: z.string(),
    prompt: z.string(),
    kind: z.enum(['text', 'choice']),
    choices: z.array(z.string()).optional(),
    credits: Credits
  })
  .openapi('SurveyQuestion')

const SurveyBase = {
  id: z.string(),
  campaignId: z.string(),
  title: z.string(),
  questions: z.array(SurveyQuestion),
  createdAt: z.number().int(),
  closedAt: orNull(z.number().int()).openapi({
    description: 'When it closed to answers; null while open.'
  })
}

const SurveyResult = z
  .object({
    ...SurveyBase,
    answers: z.array(
      z.object({ person: Person, answers: z.record(z.string(), z.string()), at: z.number().int() })
    ),
    answered: z
      .number()
      .int()
      .openapi({ description: 'How many of the campaign’s players now have answered.' }),
    waiting: z.array(Person).openapi({
      description:
        'The players the campaign has now who haven’t answered: of a closed one, those who were in it by then.'
    })
  })
  .openapi('SurveyResult')

const TableSurveys = z
  .object({
    campaign: z.string().openapi({ description: 'The campaign’s name.' }),
    surveys: z.array(SurveyResult),
    players: z
      .number()
      .int()
      .openapi({ description: 'How many players the campaign has now: who each open survey asks.' })
  })
  .openapi('TableSurveys')

const MySurvey = z
  .object({
    ...SurveyBase,
    table: z.string(),
    answers: orNull(z.record(z.string(), z.string())).openapi({
      description: 'Your answers, by question id; null before you answer.'
    }),
    answeredAt: orNull(z.number().int())
  })
  .openapi('MySurvey')

export const NewSurvey = z
  .object({
    title: z.string().trim().min(1).max(120),
    questions: z
      .array(
        z
          .object({
            prompt: z.string().trim().min(1).max(500),
            kind: z.enum(['text', 'choice']),
            choices: z.array(z.string().trim().min(1).max(100)).max(MAX_CHOICES).optional(),
            credits: Credits
          })
          .strict()
      )
      .min(1)
      .max(MAX_QUESTIONS)
  })
  .strict()

const listRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/surveys',
  summary: 'A campaign’s surveys and every answer, for whoever runs it',
  request: { params: Id },
  responses: {
    200: json(TableSurveys, 'Its surveys'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you run')
  }
})

const sendRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/surveys',
  middleware: [writeGuard] as const,
  summary: 'Send a survey to a campaign’s players: to each one’s Inbox, and by DM',
  request: { params: Id, ...body(NewSurvey) },
  responses: {
    201: json(TableSurveys, 'Sent; its surveys now'),
    400: refusal('No title, no question, or a choice question without two choices'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    415: refusal('Not JSON')
  }
})

const closeRoute = createRoute({
  method: 'post',
  path: '/surveys/{id}/close',
  middleware: [writeGuard] as const,
  summary: 'Close a survey to answers. What was answered stays',
  request: { params: Id },
  responses: {
    200: json(TableSurveys, 'Its campaign’s surveys now'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a survey of a campaign you run')
  }
})

const mineRoute = createRoute({
  method: 'get',
  path: '/surveys/{id}',
  summary: 'A survey you’re asked, with your own answers',
  request: { params: Id },
  responses: {
    200: json(MySurvey, 'The survey'),
    401: refusal('Not signed in'),
    404: refusal('Not a survey you’re asked')
  }
})

const answerRoute = createRoute({
  method: 'put',
  path: '/surveys/{id}/answers',
  middleware: [writeGuard] as const,
  summary:
    'Answer a survey you’re asked, replacing what you answered before. Only its campaign’s GMs read it',
  request: {
    params: Id,
    ...body(
      z.object({ answers: z.record(z.string().max(10), z.string().max(MAX_ANSWER)) }).strict()
    )
  },
  responses: {
    200: json(MySurvey, 'Your answers now'),
    400: refusal('Not one of its questions or choices, or nothing answered'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a survey you’re asked'),
    409: refusal('It’s closed'),
    415: refusal('Not JSON')
  }
})

const NOT_YOURS = 'You don’t run this campaign, or it’s gone.'
const NOT_ASKED = 'This survey isn’t yours to answer, or it’s gone.'

async function tableSurveys(env: V1Env['Bindings'], campaignId: string) {
  const { surveys, players } = await surveysOf(env, campaignId)
  const now = new Set(players)
  const d = db(env)
  const campaign = await d
    .select({ name: schema.campaigns.name })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  // Only a survey sent has somebody to wait for.
  const people =
    surveys.length && players.length
      ? await d
          .select({ user: schema.users, joinedAt: schema.campaignMembers.joinedAt })
          .from(schema.users)
          .leftJoin(
            schema.campaignMembers,
            and(
              eq(schema.campaignMembers.userId, schema.users.id),
              eq(schema.campaignMembers.campaignId, campaignId)
            )
          )
          .where(inArray(schema.users.id, players))
          .all()
      : []
  return TableSurveys.parse({
    campaign: campaign?.name ?? 'A campaign',
    players: players.length,
    surveys: surveys.map(({ survey, answers }) => ({
      ...survey,
      answered: answers.filter(a => now.has(a.answer.userId)).length,
      waiting: people
        // One who joined after it closed was never asked.
        .filter(({ joinedAt }) => survey.closedAt === null || (joinedAt ?? 0) <= survey.closedAt)
        .filter(({ user }) => !answers.some(a => a.answer.userId === user.id))
        .map(({ user }) => personFrom(user)),
      answers: answers.map(a => ({
        person: a.user
          ? personFrom(a.user)
          : {
              id: a.answer.userId,
              name: 'Someone',
              avatarUrl: avatarUrl(discordIdIn(a.answer.userId), null)
            },
        answers: a.answer.answers,
        at: a.answer.updatedAt
      }))
    }))
  })
}

async function mySurvey(env: V1Env['Bindings'], surveyId: string, userId: PersonId) {
  const found = await surveyForPlayer(env, surveyId, userId)
  if (!found) return undefined
  const table = await db(env)
    .select({ name: schema.campaigns.name })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, found.survey.campaignId))
    .get()
  return MySurvey.parse({
    ...found.survey,
    table: table?.name ?? 'A campaign',
    answers: found.answers,
    answeredAt: found.answeredAt
  })
}

export function surveyRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(listRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    return c.json(await tableSurveys(c.env, campaign.id), 200)
  })

  v1.openapi(sendRoute, async c => {
    const actor = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, actor)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    try {
      await createSurvey(c.env, campaign, c.req.valid('json'), actor)
    } catch (error) {
      if (error instanceof InvalidSurvey) return refuse(c, 'invalid', error.message)
      throw error
    }
    return c.json(await tableSurveys(c.env, campaign.id), 201)
  })

  v1.openapi(closeRoute, async c => {
    const actor = c.get('userId')!
    const survey = await db(c.env)
      .select()
      .from(schema.surveys)
      .where(eq(schema.surveys.id, c.req.valid('param').id))
      .get()
    const campaign = survey ? await campaignToRun(c.env, survey.campaignId, actor) : undefined
    if (!survey || !campaign)
      return refuse(c, 'not_found', 'You don’t run this survey’s campaign, or it’s gone.')
    await closeSurvey(c.env, survey.id, actor)
    return c.json(await tableSurveys(c.env, campaign.id), 200)
  })

  v1.openapi(mineRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const mine = await mySurvey(c.env, c.req.valid('param').id, userId)
    return mine ? c.json(mine, 200) : refuse(c, 'not_found', NOT_ASKED)
  })

  v1.openapi(answerRoute, async c => {
    const userId = c.get('userId')!
    const found = await surveyForPlayer(c.env, c.req.valid('param').id, userId)
    if (!found) return refuse(c, 'not_found', NOT_ASKED)
    if (found.survey.closedAt !== null) return refuse(c, 'conflict', 'That survey is closed.')
    try {
      await answerSurvey(c.env, found.survey, userId, c.req.valid('json').answers)
    } catch (error) {
      if (error instanceof SurveyClosed) return refuse(c, 'conflict', error.message)
      if (error instanceof InvalidSurvey) return refuse(c, 'invalid', error.message)
      throw error
    }
    const mine = await mySurvey(c.env, found.survey.id, userId)
    return mine ? c.json(mine, 200) : refuse(c, 'not_found', NOT_ASKED)
  })
}
