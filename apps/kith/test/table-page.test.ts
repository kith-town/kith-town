import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Env } from '../src/env.ts'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { listingFor } from '../src/hub/listings.ts'
import { ANONYMOUS } from '../src/hub/visibility.ts'
import { resetSettings } from './reset-settings.ts'
import { setWords } from './words-fixture.ts'
import { makeGm } from './gm.ts'
import { api, as, testEnv } from './helpers.ts'
import { addMember, bothIds } from './rows.ts'

/**
 * The dashboard's Tables and each one's Table Page tab: a table's own words,
 * written by whoever runs it (its GMs, whoever runs its circle) and nobody
 * else, and shown on its page.
 */
const app = createApp()

beforeEach(async () => {
  // Nobody holds the server's organiser role.
  globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
  for (const table of [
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
  await env.DB.prepare("UPDATE circles SET owner_user_id = 'owner-1' WHERE id = ?")
    .bind(FIRST_CIRCLE_ID)
    .run()
  await db(env)
    .insert(schema.circles)
    .values({ id: 'second', name: 'Second', slug: 'second' })
    .onConflictDoNothing()
  for (const id of ['owner-1', 'gm-1', 'p-1', 'org-2']) {
    await db(env)
      .insert(usersToWrite)
      .values({ ...bothIds(id), username: `u${id}`, feedToken: `t${id}` })
  }
  await makeGm(env, 'org-2', 'second')
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'hollowmere',
        name: 'Hollowmere',
        kind: 'run',
        circleId: FIRST_CIRCLE_ID,
        state: 'RUNNING',
        visibility: 'public'
      },
      { id: 'ashfall', name: 'Ashfall', kind: 'run', circleId: FIRST_CIRCLE_ID, state: 'FORMING' },
      { id: 'elsewhere', name: 'Elsewhere', kind: 'run', circleId: 'second', state: 'RUNNING' }
    ])
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'hollowmere', userId: 'gm-1', role: 'gm' },
      { campaignId: 'hollowmere', userId: 'p-1', role: 'player' }
    ])
  await setWords({
    games: [{ slug: 'hollowmere', data: { tagline: 'Old tagline', pitch: 'Line one\n\nLine two' } }]
  })
})

afterEach(async () => {
  await setWords(null)
})

describe('GET /api/v1/me/tables', () => {
  it('lists the campaigns a GM runs, and every campaign in a circle somebody runs', async () => {
    const tables = async (who: string) =>
      (
        (await (await api('GET', '/me/tables', await as(who))).json()) as {
          tables: { id: string; role: string; runs: boolean }[]
        }
      ).tables
    expect(await tables('gm-1')).toEqual([
      expect.objectContaining({ id: 'hollowmere', role: 'gm' })
    ])
    expect((await tables('owner-1')).map(t => [t.id, t.role])).toEqual([
      ['hollowmere', 'organiser'],
      ['ashfall', 'organiser']
    ])
    // Running the circle doesn't hide that they are a campaign's GM as well.
    await addMember('ashfall', 'owner-1', { role: 'gm' })
    expect((await tables('owner-1')).map(t => t.runs)).toEqual([false, true])
    expect((await tables('org-2')).map(t => t.id)).toEqual(['elsewhere'])
    expect(await tables('p-1')).toEqual([])
  })

  it('refuses somebody not signed in', async () => {
    expect((await api('GET', '/me/tables')).status).toBe(401)
  })
})

describe("a campaign's words", () => {
  it('reads what its page shows: the words entry ', async () => {
    const res = await api('GET', '/campaigns/hollowmere/words', await as('gm-1'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      tagline: 'Old tagline',
      system: null,
      pitch: 'Line one\n\nLine two',
      heroUrl: null,
      logoUrl: null,
      soundUrl: null
    })
  })

  it('is for whoever runs the campaign, and nobody else', async () => {
    for (const who of ['p-1', 'org-2']) {
      expect((await api('GET', '/campaigns/hollowmere/words', await as(who))).status).toBe(404)
      expect(
        (await api('PUT', '/campaigns/hollowmere/words', await as(who), { tagline: 'Mine now' }))
          .status
      ).toBe(404)
    }
    expect((await api('GET', '/campaigns/ashfall/words', await as('gm-1'))).status).toBe(404)
    expect((await api('GET', '/campaigns/ashfall/words', await as('owner-1'))).status).toBe(200)
    expect((await api('GET', '/campaigns/hollowmere/words')).status).toBe(401)
  })

  it('saves the fields sent, keeps the rest, and the page shows them', async () => {
    const cookie = await as('gm-1')
    const res = await api('PUT', '/campaigns/hollowmere/words', cookie, {
      pitch: 'A drowned town.\n\n**Bring a lantern.**',
      system: 'Lanternlight',
      heroUrl: '/media/abc.def.png'
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      tagline: 'Old tagline',
      system: 'Lanternlight',
      heroUrl: '/media/abc.def.png'
    })

    const listing = await listingFor(env as Env, 'campaign', 'hollowmere', ANONYMOUS)
    expect(listing).toMatchObject({
      tagline: 'Old tagline',
      pitch: 'A drowned town.\n\n**Bring a lantern.**',
      system: 'Lanternlight',
      heroUrl: '/media/abc.def.png'
    })

    // Clearing a field sticks.
    await api('PUT', '/campaigns/hollowmere/words', cookie, { tagline: '' })
    expect((await listingFor(env as Env, 'campaign', 'hollowmere', ANONYMOUS))?.tagline).toBeNull()

    const audit = await db(env).select().from(schema.auditLog).all()
    expect(audit.map(a => [a.action, a.actorUserId])).toEqual([
      ['campaign.words', 'gm-1'],
      ['campaign.words', 'gm-1']
    ])
  })

  it("refuses what it doesn't keep", async () => {
    const cookie = await as('gm-1')
    for (const body of [
      { heroUrl: 'http://plain.example/x.png' },
      { heroUrl: 'https://' },
      { heroUrl: '/media/../secret' },
      { tagline: 'x'.repeat(141) }
    ]) {
      const res = await api('PUT', '/campaigns/hollowmere/words', cookie, body)
      expect(res.status).toBe(400)
    }
    expect(
      (
        await api(
          'PUT',
          '/campaigns/hollowmere/words',
          cookie,
          { tagline: 'x' },
          { origin: 'https://evil.test' }
        )
      ).status
    ).toBe(403)
  })
})

describe('POST /api/v1/campaigns/{id}/media', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

  it('keeps a file under a fresh key and serves it', async () => {
    const res = await api('POST', '/campaigns/hollowmere/media', await as('gm-1'), png, {
      'content-type': 'image/png'
    })
    expect(res.status).toBe(201)
    const { url } = (await res.json()) as { url: string }
    expect(url).toMatch(/^\/media\/[0-9a-f-]+\.png$/)
    const served = await app.fetch(new Request(`https://kith.test${url}`), testEnv())
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(png)
  })

  it('takes the other names browsers give a type, and keeps it under its own', async () => {
    const res = await api('POST', '/campaigns/hollowmere/media', await as('gm-1'), png, {
      'content-type': 'audio/x-m4a'
    })
    expect(res.status).toBe(201)
    const { url } = (await res.json()) as { url: string }
    expect(url).toMatch(/\.m4a$/)
    const served = await app.fetch(new Request(`https://kith.test${url}`), testEnv())
    expect(served.headers.get('content-type')).toBe('audio/mp4')
  })

  it("refuses a stranger, another site, and a type it doesn't keep", async () => {
    expect(
      (
        await api('POST', '/campaigns/hollowmere/media', await as('p-1'), png, {
          'content-type': 'image/png'
        })
      ).status
    ).toBe(404)
    expect(
      (
        await api('POST', '/campaigns/hollowmere/media', undefined, png, {
          'content-type': 'image/png'
        })
      ).status
    ).toBe(401)
    expect(
      (
        await api('POST', '/campaigns/hollowmere/media', await as('gm-1'), png, {
          'content-type': 'image/png',
          'sec-fetch-site': 'cross-site'
        })
      ).status
    ).toBe(403)
    expect(
      (
        await api('POST', '/campaigns/hollowmere/media', await as('gm-1'), png, {
          'content-type': 'text/html'
        })
      ).status
    ).toBe(415)
    expect(
      (
        await api('POST', '/campaigns/hollowmere/media', await as('gm-1'), png, {
          'content-type': 'image/png',
          'content-length': ''
        })
      ).status
    ).toBe(400)
  })
})
