import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { resetSettings } from './reset-settings.ts'
import { as, call } from './helpers.ts'
import { addPerson } from './rows.ts'

const DAY = 86_400
const NOW = Math.floor(Date.now() / 1000)

beforeEach(async () => {
  for (const table of ['sessions', 'campaign_members', 'campaigns', 'sign_in_sessions', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await addPerson('1001')
  await db(env)
    .insert(schema.campaigns)
    .values({ id: 'tide', name: 'Low Tide', kind: 'run', state: 'CONCLUDED', visibility: 'public' })
  await db(env).insert(schema.campaignMembers).values({ campaignId: 'tide', userId: '1001' })
  await db(env)
    .insert(schema.sessions)
    .values(
      (['PLAYED', 'CONFIRMED', 'CANCELLED', 'JEOPARDY'] as const).map((state, i) => ({
        id: `s${i}`,
        kind: 'campaign_session' as const,
        campaignId: 'tide',
        startsAt: NOW - (i + 2) * DAY,
        endsAt: NOW - (i + 2) * DAY + 3600,
        state
      }))
    )
})

describe('a concluded campaign in the list', () => {
  const played = async (cookie?: string) => {
    const { games } = (await (await call('GET', '/api/v1/homes', cookie)).json()) as {
      games: { slug: string; played: number | null }[]
    }
    return games.find(game => game.slug === 'tide')?.played
  }

  it('says how many sessions it played, to whoever was in it', async () => {
    expect(await played(await as('1001'))).toBe(2)
  })
})
