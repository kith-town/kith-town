import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { testEnv } from './helpers.ts'

/** A circle's public page (`/c/<slug>`): its tables a stranger may see, and how many more there are. */
const app = createApp()

const bindings = () => testEnv({ DISCORD_CLIENT_SECRET: undefined })

const page = (slug: string) =>
  app.fetch(new Request(`https://kith.test/api/v1/circle-pages/${slug}`), bindings())

beforeEach(async () => {
  globalThis.fetch = (async () => new Response('unexpected', { status: 500 })) as typeof fetch
  for (const table of ['sessions', 'campaign_members', 'campaigns'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await env.DB.prepare(`DELETE FROM circles WHERE id <> '${FIRST_CIRCLE_ID}'`).run()
  await resetSettings()
  await db(env)
    .insert(schema.circles)
    .values([
      { id: 'mechs', name: 'Thursday Mechs', slug: 'thursday-mechs' },
      { id: 'lab', name: 'Lab', slug: 'lab', staging: 1 }
    ])
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'umbra',
        name: 'Umbra',
        kind: 'run',
        state: 'RUNNING',
        visibility: 'public',
        circleId: 'mechs'
      },
      {
        id: 'secret',
        name: 'Secret',
        kind: 'run',
        state: 'RUNNING',
        visibility: 'members',
        circleId: 'mechs'
      },
      {
        id: 'planning',
        name: 'Planning',
        kind: 'run',
        state: 'FORMING',
        visibility: 'organisers',
        circleId: 'mechs'
      },
      {
        id: 'old',
        name: 'Old',
        kind: 'run',
        state: 'CONCLUDED',
        visibility: 'members',
        circleId: 'mechs'
      },
      {
        id: 'elsewhere',
        name: 'Elsewhere',
        kind: 'run',
        state: 'RUNNING',
        visibility: 'public',
        circleId: FIRST_CIRCLE_ID
      }
    ])
})

describe("a circle's public page", () => {
  it('shows a stranger its public campaigns only, and counts its other live ones', async () => {
    const res = await page('thursday-mechs')
    expect(res.status).toBe(200)
    const { circle } = (await res.json()) as {
      circle: { name: string; games: { slug: string }[]; hidden: number }
    }
    expect(circle.name).toBe('Thursday Mechs')
    expect(circle.games.map(g => g.slug)).toEqual(['umbra'])
    expect(circle.hidden).toBe(1)
  })

  it('is a 404 for a test circle or no circle', async () => {
    expect((await page('lab')).status).toBe(404)
    expect((await page('nobody')).status).toBe(404)
  })
})
