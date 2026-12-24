import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { as, caller, testEnv } from './helpers.ts'
import { addMember, addPerson } from './rows.ts'

/** A campaign's lines and veils: its people's to read and add to, and never whose they are. */
const call = caller({ env: () => testEnv() })
const AT = '/api/v1/homes/umbra/lines'
const list = async (who: string) => (await call('GET', AT, await as(who))).json()
const suggestions = () => db(env).select().from(schema.suggestions).all()

beforeEach(async () => {
  for (const table of ['suggestions', 'jobs', 'campaigns', 'sign_in_sessions', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await makeGm(env, '1003')
  await addPerson('1001', 'Ada')
  await addPerson('1002', 'Bram')
  await addPerson('1003', 'Rowan')
  await addPerson('1004', 'Morgan')
  await addPerson('1009', 'Zed')
  await db(env).insert(schema.campaigns).values({
    id: 'umbra',
    name: 'The Age of Umbra',
    kind: 'run',
    state: 'RUNNING',
    visibility: 'public'
  })
  await addMember('umbra', '1001')
  await addMember('umbra', '1002')
  await addMember('umbra', '1004', { role: 'gm' })
})

describe('lines and veils', () => {
  it('are for the people in the campaign, not everybody who can see its page', async () => {
    const zed = await as('1009')
    expect((await call('GET', '/api/v1/homes/umbra', zed)).status).toBe(200)
    expect((await call('GET', AT, zed)).status).toBe(404)
    expect((await call('POST', AT, zed, { kind: 'line', body: 'x' })).status).toBe(404)
    expect((await call('GET', AT)).status).toBe(401)
    // Its circle's GM neither, unless they are in it.
    expect((await call('GET', AT, await as('1003'))).status).toBe(404)
  })

  it('are read by everybody in it, with nothing kept of who added one', async () => {
    const ada = await as('1001')
    expect((await call('POST', AT, ada, { kind: 'veil', body: ' Wounds ' })).status).toBe(200)
    expect((await call('POST', AT, ada, { kind: 'line', body: 'Spiders' })).status).toBe(200)
    expect(await list('1002')).toEqual({
      lines: [
        { id: expect.any(String), kind: 'line', body: 'Spiders' },
        { id: expect.any(String), kind: 'veil', body: 'Wounds' }
      ],
      mayRemove: false
    })
    const rows = await env.DB.prepare('SELECT * FROM campaign_lines').all()
    expect(Object.keys(rows.results[0]!).sort()).toEqual([
      'body',
      'campaign_id',
      'id',
      'kind',
      'subject'
    ])
    // The GM hears of each, from nobody.
    const told = await suggestions()
    expect(told).toHaveLength(2)
    for (const { body } of told) {
      expect(body).toContain('/games/umbra#lines')
      expect(body).not.toMatch(/spiders|wounds/i)
    }
    expect(told.every(row => row.authorUserId === null && row.createdAt % 86_400 === 0)).toBe(true)
  })

  it('keep the stricter of the two for one subject', async () => {
    const ada = await as('1001')
    for (const [kind, body] of [
      ['veil', 'Spiders'],
      ['line', 'spiders'],
      ['veil', 'SPIDERS']
    ])
      await call('POST', AT, ada, { kind, body })
    const { lines } = (await list('1001')) as { lines: unknown[] }
    expect(lines).toEqual([{ id: expect.any(String), kind: 'line', body: 'Spiders' }])
  })

  it('tell the GM of a GM’s own too, so a missing note says nothing', async () => {
    await call('POST', AT, await as('1004'), { kind: 'line', body: 'Spiders' })
    expect(await suggestions()).toMatchObject([{ authorUserId: null }])
  })

  it('stay one entry when two people name a subject at once', async () => {
    const [ada, bram] = [await as('1001'), await as('1002')]
    await Promise.all([
      call('POST', AT, ada, { kind: 'veil', body: 'Spiders' }),
      call('POST', AT, bram, { kind: 'line', body: 'spiders' })
    ])
    expect(await list('1001')).toMatchObject({ lines: [{ kind: 'line' }] })
  })

  it('refuse one with no words, or too many', async () => {
    const ada = await as('1001')
    for (const body of ['  ', 'x'.repeat(201)])
      expect((await call('POST', AT, ada, { kind: 'line', body })).status).toBe(400)
  })

  it('are taken off by whoever runs the campaign alone', async () => {
    await call('POST', AT, await as('1001'), { kind: 'line', body: 'Spiders' })
    const { lines } = (await list('1004')) as { lines: { id: string }[] }
    const one = `${AT}/${lines[0]!.id}`
    expect((await call('DELETE', one, await as('1001'), {})).status).toBe(403)
    const gone = await call('DELETE', one, await as('1004'), {})
    expect(await gone.json()).toEqual({ lines: [], mayRemove: true })
  })

  it('wait in the GM’s Inbox as one thing of their own, until the list is opened', async () => {
    const waiting = async (who: string) =>
      ((await (await call('GET', '/api/v1/me/inbox', await as(who))).json()) as { items: Lines[] })
        .items
    type Lines = { kind: string; suggestionId: string }
    for (const body of ['Spiders', 'Wounds'])
      await call('POST', AT, await as('1001'), { kind: 'line', body })
    const [item, ...rest] = await waiting('1004')
    expect(rest).toEqual([])
    expect(item).toMatchObject({ kind: 'lines', table: { id: 'umbra' } })
    expect(JSON.stringify(item)).not.toMatch(/spiders|wounds|ada/i)
    expect(await waiting('1001')).toEqual([])
    // The circle's owner runs it too, but isn't in it: the list isn't theirs to open.
    expect(await waiting('1003')).toEqual([])
    await call('PUT', `/api/v1/suggestions/${item!.suggestionId}`, await as('1004'), { read: true })
    expect(await waiting('1004')).toEqual([])
    expect((await suggestions()).every(row => row.readAt !== null)).toBe(true)
  })

  it('leave the Inbox once one is taken off, and a suggestion in the same box stays', async () => {
    await call('POST', AT, await as('1001'), { kind: 'line', body: 'Spiders' })
    await call('POST', '/api/v1/homes/umbra/suggestions', await as('1001'), {
      body: 'More maps.',
      anonymous: true
    })
    const { lines } = (await list('1004')) as { lines: { id: string }[] }
    await call('DELETE', `${AT}/${lines[0]!.id}`, await as('1004'), {})
    const left = (await suggestions()).filter(row => row.readAt === null)
    expect(left).toMatchObject([{ body: 'More maps.' }])
  })

  it('go with their campaign', async () => {
    await call('POST', AT, await as('1001'), { kind: 'line', body: 'Spiders' })
    await env.DB.prepare('DELETE FROM campaigns').run()
    expect(await env.DB.prepare('SELECT count(*) AS n FROM campaign_lines').first('n')).toBe(0)
  })
})
