import { describe, expect, test } from 'bun:test'
import { KithError, kithGateway, managedTable } from '../src/index'
import { fakeKith } from '../src/testing'

const refusal = (asked: Promise<unknown>): Promise<unknown> =>
  asked.then(
    () => undefined,
    (error: unknown) => error
  )

describe('fakeKith', () => {
  test('its GM runs the table, and a player sits at it', async () => {
    const { binding, state } = fakeKith()
    expect(await managedTable(kithGateway(binding, '1'), 'c1')).toMatchObject({
      name: 'The Hollow Crown',
      runs: true,
      member: true,
      channel: { channelId: '200000000000000002' },
      recent: [{ recaps: [{ body: 'It held.' }] }]
    })
    expect(await managedTable(kithGateway(binding, '2'), 'c1')).toMatchObject({ runs: false })
    // Anybody else sees the table, never what is said or posted at it.
    expect(await managedTable(kithGateway(binding, '9'), 'c1')).toMatchObject({
      member: false,
      channel: null,
      recent: [{ recaps: [] }]
    })
    expect(await managedTable(kithGateway(binding), 'c1')).toMatchObject({ recent: [] })
    expect(state.viewers).toEqual(['1', '2', '9', null])
    expect(await managedTable(kithGateway(binding, '1'), 'c9')).toBeNull()
  })

  test('takes the table, its people and its name from the test', async () => {
    const { binding } = fakeKith({ campaignId: 'umbra', name: 'Umbra', gm: '7', players: ['8'] })
    const kith = kithGateway(binding, '7')
    expect((await kith.campaign('umbra')).listing.name).toBe('Umbra')
    expect(await kith.campaign('umbra')).toMatchObject({ canEdit: true, member: true })
    expect((await kithGateway(binding, '8').campaign('umbra')).member).toBe(true)
  })

  test('played a week ago and plays again in a week, in unix seconds as Kith gives them', async () => {
    const now = Date.parse('2027-01-08T19:00:00Z') / 1000
    const kith = kithGateway(fakeKith({ now }).binding, '2')
    const { upcoming, past } = (await kith.campaignTable('c1')).sessions
    expect(upcoming[0]).toMatchObject({
      startsAt: Date.parse('2027-01-15T19:00:00Z') / 1000,
      day: '2027-01-15',
      dayLabel: new Date('2027-01-15').toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC'
      })
    })
    expect(past[0]?.startsAt).toBe(Date.parse('2027-01-01T19:00:00Z') / 1000)
    const today = await kithGateway(fakeKith().binding, '2').campaignTable('c1')
    expect((today.sessions.upcoming[0]?.startsAt ?? 0) * 1000).toBeGreaterThan(Date.now())
  })

  test('keeps an answer for the person who gave it', async () => {
    const { binding } = fakeKith()
    await kithGateway(binding, '2').rsvp('s1', { intent: 'in' })
    const intentOf = async (viewer: string) =>
      (await kithGateway(binding, viewer).campaignTable('c1')).sessions.upcoming[0]?.myIntent
    expect(await intentOf('2')).toBe('in')
    expect(await intentOf('1')).toBeNull()
  })

  test('answers with the session, on hold while anybody is out', async () => {
    const kith = kithGateway(fakeKith().binding, '2')
    expect((await kith.rsvp('s1', { intent: 'out' })).session).toMatchObject({
      state: 'JEOPARDY',
      attendance: [{ person: { id: 'p2' }, intent: 'out' }]
    })
    expect((await kith.campaignTable('c1')).sessions.upcoming[0]).toMatchObject({
      state: 'JEOPARDY',
      inJeopardy: true,
      quorum: { met: false }
    })
    await kith.rsvp('s1', { intent: 'in', note: 'running late' })
    expect((await kith.session('s1')).state).toBe('SCHEDULED')
  })

  test('keeps the Stop Sign and a site’s own campaign', async () => {
    const { binding, state } = fakeKith()
    const kith = kithGateway(binding, '2')
    expect((await kith.stop('c1')).posted).toBe(true)
    expect(state.stops).toEqual(['2'])
    const body = { siteCampaignId: 'camp1', name: 'Rook' }
    expect(await kith.siteCampaign(body)).toEqual({ campaignId: 'c1' })
    expect(state.asked).toEqual([{ viewer: '2', body }])
    // Asked again, the same table; never another GM's.
    expect(await kith.siteCampaign(body)).toEqual({ campaignId: 'c1' })
    const clash = await refusal(kithGateway(binding, '9').siteCampaign(body))
    expect((clash as KithError).code).toBe('conflict')
  })

  test('offers its GM the table to link, until it is picked', async () => {
    const { binding, state } = fakeKith({ name: 'Rook' })
    const gm = kithGateway(binding, '1')
    expect(await gm.tablesToLink()).toEqual({ campaigns: [{ campaignId: 'c1', name: 'Rook' }] })
    expect(await kithGateway(binding, '2').tablesToLink()).toEqual({ campaigns: [] })
    const body = { siteCampaignId: 'camp1', name: 'Rook', campaignId: 'c1' }
    const clash = await refusal(kithGateway(binding, '2').siteCampaign(body))
    expect((clash as KithError).code).toBe('conflict')
    expect(await gm.siteCampaign(body)).toEqual({ campaignId: 'c1' })
    expect(state.asked).toEqual([{ viewer: '1', body }])
    expect(await gm.tablesToLink()).toEqual({ campaigns: [] })
  })

  test('refuses what Kith refuses, and keeps none of it', async () => {
    const { binding, state } = fakeKith()
    const as = (viewer?: string) => kithGateway(binding, viewer)
    const code = async (asked: Promise<unknown>) => ((await refusal(asked)) as KithError).code
    expect(await code(as('').me())).toBe('invalid')
    expect(await code(as().rsvp('s1', { intent: 'in' }))).toBe('unauthenticated')
    expect(await code(as().stop('c1'))).toBe('unauthenticated')
    expect(await code(as().session('s1'))).toBe('unauthenticated')
    expect(await code(as('9').session('s1'))).toBe('not_found')
    expect(await code(as().siteCampaign({ siteCampaignId: 'camp1', name: 'Rook' }))).toBe('invalid')
    expect(await code(as('9').rsvp('s1', { intent: 'in' }))).toBe('not_found')
    expect(await code(as('2').rsvp('s1', { intent: 'late' as 'in' }))).toBe('invalid')
    expect(await code(as('2').rsvp('s1', { intent: 'in', note: 'x'.repeat(501) }))).toBe('invalid')
    const long = { siteCampaignId: 'camp1', name: 'R'.repeat(101) }
    expect(await code(as('1').siteCampaign(long))).toBe('invalid')
    expect([state.stops, state.asked]).toEqual([[], []])
    expect(state.intents.size).toBe(0)
  })

  test('hides a members-only table until the person is seated', async () => {
    const { binding, state } = fakeKith()
    state.membersOnly = true
    expect((await kithGateway(binding, '2').campaign('c1')).member).toBe(true)
    const kith = kithGateway(binding, '9')
    expect(await managedTable(kith, 'c1')).toBeNull()
    state.seated.add('9')
    expect(await managedTable(kith, 'c1')).toMatchObject({ member: true })
  })

  test('is unreachable, or refuses, when the test says so', async () => {
    const { binding, state } = fakeKith()
    state.up = false
    expect(await refusal(kithGateway(binding, '1').campaign('c1'))).toBeInstanceOf(TypeError)
    state.up = true
    state.odd = true
    const odd = await refusal(kithGateway(binding, '1').campaign('c1'))
    expect(odd).toBeInstanceOf(KithError)
    expect((odd as KithError).code).toBe('invalid')
    expect(state.asks).toEqual(['GET /v1/campaigns/c1', 'GET /v1/campaigns/c1'])
  })
})
