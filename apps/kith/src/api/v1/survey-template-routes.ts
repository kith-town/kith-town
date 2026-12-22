import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { InvalidSurvey } from '../../surveys/index.ts'
import {
  MAX_TEMPLATES,
  changeTemplate,
  deleteTemplate,
  saveTemplate,
  templatesFor
} from '../../surveys/templates.ts'
import { Id, body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { NewSurvey, SurveyQuestion } from './survey-routes.ts'

/**
 * What a survey can start from (`src/surveys/templates.ts`): Kith's own
 * templates, and yours. Sending one is `POST /campaigns/{id}/surveys` with its
 * title and questions, changed or not.
 */
const SurveyTemplate = z
  .object({
    id: z.string(),
    title: z.string(),
    questions: z.array(SurveyQuestion.omit({ id: true })),
    about: z
      .string()
      .optional()
      .openapi({ description: 'Which campaigns one of Kith.town’s own is for.' }),
    builtIn: z
      .boolean()
      .openapi({ description: 'Kith.town’s own: copy it to change it. Otherwise it’s yours.' })
  })
  .openapi('SurveyTemplate')

const SurveyTemplates = z.object({ templates: z.array(SurveyTemplate) }).openapi('SurveyTemplates')

const listRoute = createRoute({
  method: 'get',
  path: '/me/survey-templates',
  summary: 'What you can start a survey from: Kith.town’s own templates, then yours',
  responses: {
    200: json(SurveyTemplates, 'The templates'),
    401: refusal('Not signed in')
  }
})

const saveRoute = createRoute({
  method: 'post',
  path: '/me/survey-templates',
  middleware: [writeGuard] as const,
  summary: 'Save a survey template of your own, new or copied from another',
  request: { ...body(NewSurvey) },
  responses: {
    201: json(SurveyTemplate, 'Saved'),
    400: refusal('No title, no question, or a choice question without two choices'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    409: refusal(`Already ${MAX_TEMPLATES} templates; delete one first`),
    415: refusal('Not JSON')
  }
})

const changeRoute = createRoute({
  method: 'put',
  path: '/me/survey-templates/{id}',
  middleware: [writeGuard] as const,
  summary: 'Change a survey template of yours. Surveys already sent from it stay as they were',
  request: { params: Id, ...body(NewSurvey) },
  responses: {
    200: json(SurveyTemplate, 'The template now'),
    400: refusal('No title, no question, or a choice question without two choices'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a template of yours'),
    415: refusal('Not JSON')
  }
})

const deleteRoute = createRoute({
  method: 'delete',
  path: '/me/survey-templates/{id}',
  middleware: [writeGuard] as const,
  summary: 'Delete a survey template of yours. Surveys already sent from it stay',
  request: { params: Id },
  responses: {
    200: json(SurveyTemplates, 'The templates now'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a template of yours'),
    415: refusal('Not JSON')
  }
})

const NOT_YOURS = 'You have no such template.'

export function surveyTemplateRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(listRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(SurveyTemplates.parse({ templates: await templatesFor(c.env, userId) }), 200)
  })

  v1.openapi(saveRoute, async c => {
    try {
      const saved = await saveTemplate(c.env, c.get('userId')!, c.req.valid('json'))
      return saved
        ? c.json(SurveyTemplate.parse(saved), 201)
        : refuse(
            c,
            'conflict',
            `You have ${MAX_TEMPLATES} templates already. Delete one you don’t use first.`
          )
    } catch (error) {
      if (error instanceof InvalidSurvey) return refuse(c, 'invalid', error.message)
      throw error
    }
  })

  v1.openapi(changeRoute, async c => {
    try {
      const { id } = c.req.valid('param')
      const saved = await changeTemplate(c.env, c.get('userId')!, id, c.req.valid('json'))
      return saved ? c.json(SurveyTemplate.parse(saved), 200) : refuse(c, 'not_found', NOT_YOURS)
    } catch (error) {
      if (error instanceof InvalidSurvey) return refuse(c, 'invalid', error.message)
      throw error
    }
  })

  v1.openapi(deleteRoute, async c => {
    const userId = c.get('userId')!
    if (!(await deleteTemplate(c.env, userId, c.req.valid('param').id)))
      return refuse(c, 'not_found', NOT_YOURS)
    return c.json(SurveyTemplates.parse({ templates: await templatesFor(c.env, userId) }), 200)
  })
}
