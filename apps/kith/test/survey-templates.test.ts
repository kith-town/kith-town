import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { MAX_CHOICES, MAX_QUESTIONS, checkSurvey } from '../src/surveys/index.ts'
import { BUILT_IN, MAX_TEMPLATES } from '../src/surveys/templates.ts'
import { api, as } from './helpers.ts'
import { addCampaign, bothIds } from './rows.ts'

/**
 * Survey templates (Jrvs, Dec 22): Kith's own are there for everybody and
 * changed by nobody; a copy is yours alone; none is sent until a GM sends it.
 */
const GM = '100000000000000001'
const OTHER = '100000000000000002'

type Template = {
  id: string
  title: string
  builtIn: boolean
  questions: { prompt: string; kind: string; choices?: string[]; credits?: string[] }[]
}
const call = async (method: string, path: string, who?: string, body?: unknown) =>
  api(method, path, who && (await as(who)), body)
const list = async (who: string) =>
  ((await (await call('GET', '/me/survey-templates', who)).json()) as { templates: Template[] })
    .templates
const save = async (who: string, body: unknown) =>
  (await (await call('POST', '/me/survey-templates', who, body)).json()) as Template

const MINE = { title: 'Mine', questions: [{ prompt: 'Snacks?', kind: 'text' }] }

beforeEach(async () => {
  for (const table of [
    'survey_templates',
    'surveys',
    'jobs',
    'audit_log',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await db(env)
    .insert(usersToWrite)
    .values([GM, OTHER].map((id, i) => ({ ...bothIds(id), username: `u${i}`, feedToken: `t${i}` })))
})

describe('Kith.town’s own templates', () => {
  it('offers the Session Zero Checklist to everybody signed in', async () => {
    expect((await call('GET', '/me/survey-templates')).status).toBe(401)
    expect(await list(GM)).toEqual([
      expect.objectContaining({
        id: 'session-zero',
        title: 'Session Zero Checklist',
        builtIn: true
      }),
      expect.objectContaining({
        id: 'session-zero-duality-town',
        title: 'Session Zero Checklist for Duality.town',
        about: 'Daggerheart™ Compatible.',
        builtIn: true
      })
    ])
  })

  it.each(BUILT_IN)('$title can be sent, and copied with room to add to', template => {
    expect(() => checkSurvey(template)).not.toThrow()
    expect(template.questions.length).toBeLessThan(MAX_QUESTIONS)
    for (const q of template.questions) {
      expect(q.prompt.length).toBeLessThanOrEqual(500)
      expect((q.choices ?? []).length).toBeLessThanOrEqual(MAX_CHOICES)
      for (const c of q.choices ?? []) expect(c.length).toBeLessThanOrEqual(100)
    }
  })

  // DPCGL §2.5: never in a title, and only ever as "Compatible".
  it('keep a game’s trademark out of their titles', () => {
    for (const t of BUILT_IN) expect(t.title).not.toMatch(/daggerheart/i)
  })

  it('is sent as it comes by a GM, and only when they send it', async () => {
    await addCampaign('umbra', { name: 'Umbra', visibility: 'public', circleId: FIRST_CIRCLE_ID })
    await db(env)
      .insert(schema.campaignMembers)
      .values([
        { campaignId: 'umbra', userId: bothIds(GM).id, role: 'gm' },
        { campaignId: 'umbra', userId: bothIds(OTHER).id, role: 'player' }
      ])
    const { title, questions } = (await list(GM))[0]!
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM surveys').first('n')).toBe(0)
    const sent = await call('POST', '/campaigns/umbra/surveys', GM, { title, questions })
    expect(sent.status).toBe(201)
    const { surveys } = (await sent.json()) as {
      surveys: { questions: { credits?: string[] }[] }[]
    }
    expect(surveys[0]!.questions.map(q => q.credits)).toEqual(questions.map(q => q.credits))
  })

  it('can’t be changed or deleted', async () => {
    expect((await call('PUT', '/me/survey-templates/session-zero', GM, MINE)).status).toBe(404)
    expect((await call('DELETE', '/me/survey-templates/session-zero', GM, {})).status).toBe(404)
    expect((await list(GM))[0]!.title).toBe('Session Zero Checklist')
  })
})

describe('your own templates', () => {
  it('start as a copy, change, and go, and are nobody else’s', async () => {
    const { questions } = (await list(GM))[0]!
    const copy = await save(GM, { title: 'Copy of Session Zero Checklist', questions })
    // The tools' makers stay credited in the copy.
    expect(copy).toMatchObject({ builtIn: false, questions })
    expect(copy.questions.some(q => q.credits?.includes('lines-and-veils'))).toBe(true)
    expect((await list(GM)).map(t => t.title)).toEqual([
      ...BUILT_IN.map(t => t.title),
      'Copy of Session Zero Checklist'
    ])
    expect(await list(OTHER)).toHaveLength(BUILT_IN.length)

    const at = `/me/survey-templates/${copy.id}`
    expect((await call('PUT', at, OTHER, MINE)).status).toBe(404)
    expect((await call('DELETE', at, OTHER, {})).status).toBe(404)

    expect(await (await call('PUT', at, GM, MINE)).json()).toMatchObject({ id: copy.id, ...MINE })
    expect((await call('DELETE', at, GM, {})).status).toBe(200)
    expect(await list(GM)).toHaveLength(BUILT_IN.length)
  })

  it('refuses what could never be sent', async () => {
    const bad = { title: 'x', questions: [{ prompt: 'Tone', kind: 'choice', choices: ['Grim'] }] }
    expect((await call('POST', '/me/survey-templates', GM, bad)).status).toBe(400)
    const { id } = await save(GM, MINE)
    expect((await call('PUT', `/me/survey-templates/${id}`, GM, bad)).status).toBe(400)
  })

  it(`stops at ${MAX_TEMPLATES}`, async () => {
    await env.DB.prepare(
      `INSERT INTO survey_templates (id, user_id, title, questions)
       WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1)
       SELECT 't' || i, ?2, 'T', '[]' FROM n`
    )
      .bind(MAX_TEMPLATES, bothIds(GM).id)
      .run()
    expect((await call('POST', '/me/survey-templates', GM, MINE)).status).toBe(409)
  })
})
