import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { dmSurvey } from '../src/surveys/index.ts'
import { resetSettings } from './reset-settings.ts'
import { api, as, testEnv } from './helpers.ts'
import { addCampaign, bothIds } from './rows.ts'

/**
 * Private surveys: whoever runs a table sends one; each player answers their
 * own, from the Inbox or the DM; only whoever runs the table reads the answers.
 */
const app = createApp()
const GM = '100000000000000001'
const ADA = '100000000000000002'
const BEA = '100000000000000003'
const STRANGER = '100000000000000004'
let dms: { to: string; content: string }[] = []
/** What Discord answers a DM to them with, when it won't take it. */
let refusals: Record<string, () => Response> = {}

const call = async (method: string, path: string, who?: string, body?: unknown) =>
  api(method, path, who && (await as(who)), body)

const SESSION_ZERO = {
  title: 'Session zero',
  questions: [
    { prompt: 'Anything off the campaign?', kind: 'text' },
    { prompt: 'Tone', kind: 'choice', choices: ['Grim', 'Heroic'] }
  ]
}

async function send(body: unknown = SESSION_ZERO) {
  const res = await call('POST', '/campaigns/umbra/surveys', GM, body)
  const json = (await res.json()) as {
    surveys: {
      id: string
      answers: { person: { id: string }; answers: Record<string, string> }[]
    }[]
    players: number
  }
  return { res, json, id: json.surveys?.[0]?.id ?? '' }
}

beforeEach(async () => {
  dms = []
  refusals = {}
  let open = ''
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/users/@me/channels')) {
      open = (JSON.parse(String(init?.body)) as { recipient_id: string }).recipient_id
      return Response.json({ id: `dm-${open}` })
    }
    const dm = url.match(/\/channels\/dm-(\d+)\/messages$/)
    const refusal = dm && refusals[dm[1]!]
    if (refusal) return refusal()
    if (dm) {
      dms.push({
        to: dm[1]!,
        content: (JSON.parse(String(init?.body)) as { content: string }).content
      })
      return Response.json({ id: `m${dms.length}` })
    }
    if (/\/members\/\d+/.test(url)) return Response.json({ roles: [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch
  for (const table of [
    'survey_answers',
    'surveys',
    'signups',
    'jobs',
    'publications',
    'audit_log',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await db(env)
    .insert(schema.users)
    .values(
      [GM, ADA, BEA, STRANGER].map((id, i) => ({
        ...bothIds(id),
        username: `u${i}`,
        globalName: ['Gale', 'Ada', 'Bea', 'Sam'][i]!,
        feedToken: `t${i}`
      }))
    )
  await addCampaign('umbra', { name: 'Umbra', visibility: 'public', circleId: FIRST_CIRCLE_ID })
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'umbra', userId: GM, role: 'gm' },
      { campaignId: 'umbra', userId: ADA, role: 'player' },
      { campaignId: 'umbra', userId: BEA, role: 'player' }
    ])
})

describe('sending a survey', () => {
  it('asks whoever has signed up before the campaign has regular sessions', async () => {
    await db(env).update(schema.campaigns).set({ state: 'FORMING' })
    await db(env).insert(schema.signups).values({
      targetType: 'campaign_forming',
      targetId: 'umbra',
      userId: STRANGER,
      state: 'in'
    })
    const { json, id } = await send()
    expect(json.players).toBe(3)
    expect((await call('GET', `/surveys/${id}`, STRANGER)).status).toBe(200)
    const inbox = await (await call('GET', '/me/inbox', STRANGER)).text()
    expect(inbox).toContain(id)
    await dmSurvey(env, id)
    expect(dms.map(dm => dm.to)).toContain(STRANGER)
  })

  it('is for whoever runs the campaign, and asks each of its players', async () => {
    const { res, json, id } = await send()
    expect(res.status).toBe(201)
    expect(json.players).toBe(2)
    const row = await db(env).select().from(schema.surveys).where(eq(schema.surveys.id, id)).get()
    expect(row?.circleId).toBe(FIRST_CIRCLE_ID)
    expect(row?.questions.map(q => q.id)).toEqual(['q1', 'q2'])
    expect((await call('POST', '/campaigns/umbra/surveys', ADA, SESSION_ZERO)).status).toBe(404)
    expect((await call('GET', '/campaigns/umbra/surveys', ADA)).status).toBe(404)
  })

  it('refuses a choice question without two choices', async () => {
    const res = await call('POST', '/campaigns/umbra/surveys', GM, {
      title: 'x',
      questions: [{ prompt: 'Tone', kind: 'choice', choices: ['Grim'] }]
    })
    expect(res.status).toBe(400)
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM surveys').first('n')).toBe(0)
  })

  it('DMs each player once, with its link, and nobody else', async () => {
    const { id } = await send()
    await dmSurvey(testEnv(), id)
    await dmSurvey(testEnv(), id)
    expect(dms.map(d => d.to).sort()).toEqual([ADA, BEA])
    expect(dms[0]!.content).toContain(`https://kith.town/surveys/${id}`)
    expect(dms[0]!.content).toContain('Only the campaign’s GM and its circle’s GM see your answers')
  })

  it('goes on past a player who shares no server with the bot, or whom Discord fails', async () => {
    const { id } = await send()
    refusals = {
      [ADA]: () => Response.json({ code: 50278, message: 'No mutual guilds' }, { status: 403 })
    }
    await dmSurvey(testEnv(), id)
    expect(dms.map(d => d.to)).toEqual([BEA])

    // A failure is still the job's to try again, once everybody else has theirs.
    await env.DB.prepare('DELETE FROM publications').run()
    dms = []
    refusals = { [ADA]: () => new Response('down', { status: 503 }) }
    await expect(dmSurvey(testEnv(), id)).rejects.toThrow()
    expect(dms.map(d => d.to)).toEqual([BEA])
  })
})

describe("a test campaign's survey", () => {
  it('DMs nobody and waits in no Inbox', async () => {
    await env.DB.prepare("UPDATE campaigns SET staging = 1 WHERE id = 'umbra'").run()
    const { id } = await send()
    await dmSurvey(testEnv(), id)
    expect(dms).toEqual([])
    const items = (
      (await (await call('GET', '/me/inbox', ADA)).json()) as { items: { kind: string }[] }
    ).items
    expect(items.some(i => i.kind === 'survey')).toBe(false)
  })
})

describe('answering one', () => {
  it("waits in a player's Inbox until they answer, and only theirs", async () => {
    const { id } = await send()
    const inbox = async (who: string) =>
      (
        (await (await call('GET', '/me/inbox', who)).json()) as {
          items: { kind: string; surveyId?: string }[]
        }
      ).items
    expect((await inbox(ADA)).filter(i => i.kind === 'survey').map(i => i.surveyId)).toEqual([id])
    expect((await inbox(STRANGER)).some(i => i.kind === 'survey')).toBe(false)
    expect(
      (await call('PUT', `/surveys/${id}/answers`, ADA, { answers: { q1: 'Spiders', q2: 'Grim' } }))
        .status
    ).toBe(200)
    expect((await inbox(ADA)).some(i => i.kind === 'survey')).toBe(false)
  })

  it('of a closed one, waits for nobody who joined since', async () => {
    const { id } = await send()
    await env.DB.prepare('UPDATE surveys SET closed_at = 1000 WHERE id = ?').bind(id).run()
    await env.DB.prepare('UPDATE campaign_members SET joined_at = 2000').run()
    const { surveys } = (await (await call('GET', '/campaigns/umbra/surveys', GM)).json()) as {
      surveys: { waiting: unknown[] }[]
    }
    expect(surveys[0]!.waiting).toEqual([])
  })

  it("keeps each player's answers from the others; the GM reads them all", async () => {
    const { id } = await send()
    await call('PUT', `/surveys/${id}/answers`, ADA, { answers: { q1: 'Spiders' } })
    const bea = (await (await call('GET', `/surveys/${id}`, BEA)).json()) as {
      answers: unknown
      title: string
      table: string
    }
    expect(bea.answers).toBeNull()
    expect(bea.table).toBe('Umbra')
    expect((await call('GET', `/surveys/${id}`, STRANGER)).status).toBe(404)
    expect((await call('GET', `/surveys/${id}`, GM)).status).toBe(404)
    const results = (await (await call('GET', '/campaigns/umbra/surveys', GM)).json()) as {
      campaign: string
      players: number
      surveys: {
        answered: number
        waiting: { id: string }[]
        answers: { person: { name: string }; answers: Record<string, string> }[]
      }[]
    }
    expect(results.campaign).toBe('Umbra')
    expect(results.surveys[0]!.waiting).toHaveLength(results.players - 1)
    expect(results.surveys[0]!.answered).toBe(1)
    expect(results.surveys[0]!.answers).toEqual([
      expect.objectContaining({
        person: expect.objectContaining({ name: 'Ada' }),
        answers: { q1: 'Spiders' }
      })
    ])
  })

  it('takes only its own questions and choices, and nothing once closed', async () => {
    const { id } = await send()
    expect(
      (await call('PUT', `/surveys/${id}/answers`, ADA, { answers: { q2: 'Silly' } })).status
    ).toBe(400)
    expect(
      (await call('PUT', `/surveys/${id}/answers`, ADA, { answers: { q9: 'x' } })).status
    ).toBe(400)
    // Nothing answered is no answer: it would take the survey out of their Inbox.
    expect(
      (await call('PUT', `/surveys/${id}/answers`, ADA, { answers: { q1: '  ' } })).status
    ).toBe(400)
    expect(
      (await call('PUT', `/surveys/${id}/answers`, STRANGER, { answers: { q1: 'x' } })).status
    ).toBe(404)
    expect((await call('POST', `/surveys/${id}/close`, ADA, {})).status).toBe(404)
    expect((await call('POST', `/surveys/${id}/close`, GM, {})).status).toBe(200)
    expect(
      (await call('PUT', `/surveys/${id}/answers`, ADA, { answers: { q1: 'late' } })).status
    ).toBe(409)
    await dmSurvey(testEnv(), id)
    expect(dms).toEqual([])
  })
})
