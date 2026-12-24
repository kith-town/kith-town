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
    const { roster } = await kithGateway(binding, '9').roster('c1')
    expect(roster.map(s => s.person?.id)).toEqual(['1', undefined])
    expect(state.viewers).toEqual(['1', '2', '9', null, '9'])
    expect(await managedTable(kithGateway(binding, '1'), 'c9')).toBeNull()
  })

  test('takes the table, its people and its name from the test', async () => {
    const { binding } = fakeKith({ campaignId: 'umbra', name: 'Umbra', gm: '7', players: ['8'] })
    const kith = kithGateway(binding, '7')
    expect((await kith.campaign('umbra')).listing.name).toBe('Umbra')
    const { roster } = await kith.roster('umbra')
    expect(roster.map(s => [s.person?.id, s.role])).toEqual([
      ['7', 'gm'],
      ['8', 'player']
    ])
  })

  test('played a week ago and plays again in a week, in unix seconds as Kith gives them', async () => {
    const now = Date.parse('2027-01-08T19:00:00Z') / 1000
    const kith = kithGateway(fakeKith({ now }).binding, '2')
    const { upcoming, past } = await kith.campaignSessions('c1')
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
    const today = await kithGateway(fakeKith().binding, '2').campaignSessions('c1')
    expect((today.upcoming[0]?.startsAt ?? 0) * 1000).toBeGreaterThan(Date.now())
  })

  test('gives its GM one seat, whoever plays', async () => {
    const { roster } = await kithGateway(fakeKith({ gm: '2' }).binding, '2').roster('c1')
    expect(roster.map(s => s.role)).toEqual(['gm'])
  })

  test('keeps an answer for the person who gave it', async () => {
    const { binding } = fakeKith()
    await kithGateway(binding, '2').rsvp('s1', { intent: 'in' })
    const intentOf = async (viewer: string) =>
      (await kithGateway(binding, viewer).campaignSessions('c1')).upcoming[0]?.myIntent
    expect(await intentOf('2')).toBe('in')
    expect(await intentOf('1')).toBeNull()
  })

  test('answers with the session, on hold while anybody is out', async () => {
    const kith = kithGateway(fakeKith().binding, '2')
    expect((await kith.rsvp('s1', { intent: 'out' })).session).toMatchObject({
      state: 'JEOPARDY',
      attendance: [{ person: { id: '2' }, intent: 'out' }]
    })
    expect((await kith.campaignSessions('c1')).upcoming[0]).toMatchObject({
      state: 'JEOPARDY',
      inJeopardy: true,
      quorum: { met: false }
    })
    await kith.rsvp('s1', { intent: 'in', note: 'running late' })
    expect((await kith.session('s1')).state).toBe('SCHEDULED')
  })

  test('keeps the character put on a seat, the Stop Sign and a site’s own campaign', async () => {
    const { binding, state } = fakeKith()
    const kith = kithGateway(binding, '2')
    await kith.character('c1', { name: ' Rook ', sheetUrl: '  ' })
    expect((await kith.roster('c1')).roster[1]).toMatchObject({
      character: 'Rook',
      sheetUrl: null,
      mine: true,
      characterSite: 'site'
    })
    await kith.character('c1', { name: null })
    expect((await kith.roster('c1')).roster[1]).toMatchObject({ character: null })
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

  test('seats somebody once', async () => {
    const kith = kithGateway(fakeKith().binding, '9')
    expect((await kith.seat('c1', { invited: true })).outcome).toBe('seated')
    expect((await kith.campaign('c1')).member).toBe(true)
    expect((await kith.seat('c1', { invited: true })).outcome).toBe('already')
  })

  test('gives a seat up once, and never its GM’s', async () => {
    const { binding, state } = fakeKith()
    const kith = kithGateway(binding, '9')
    const code = async (asked: Promise<unknown>) => ((await refusal(asked)) as KithError).code
    await kith.seat('c1', { invited: true })
    expect(await kith.leave('c1', { removed: true })).toEqual({ ok: true })
    expect(state.left).toEqual([{ viewer: '9', body: { removed: true } }])
    expect((await kith.campaign('c1')).member).toBe(false)
    expect(await code(kith.leave('c1'))).toBe('not_found')
    // Their page there opening is no wish to be back; its invite is.
    expect(await code(kith.seat('c1', { invited: false }))).toBe('conflict')
    expect((await kith.seat('c1', { invited: true })).outcome).toBe('seated')
    expect(await code(kithGateway(binding, '1').leave('c1'))).toBe('conflict')
  })

  test('refuses what Kith refuses, and keeps none of it', async () => {
    const { binding, state } = fakeKith()
    const as = (viewer?: string) => kithGateway(binding, viewer)
    const code = async (asked: Promise<unknown>) => ((await refusal(asked)) as KithError).code
    const rook = { name: 'Rook' }
    expect(await code(as().rsvp('s1', { intent: 'in' }))).toBe('unauthenticated')
    expect(await code(as().seat('c1', { invited: true }))).toBe('unauthenticated')
    expect(await code(as('').seat('c1', { invited: true }))).toBe('invalid')
    expect(await code(as().stop('c1'))).toBe('unauthenticated')
    expect(await code(as().session('s1'))).toBe('unauthenticated')
    expect(await code(as('9').session('s1'))).toBe('not_found')
    expect(await code(as().siteCampaign({ siteCampaignId: 'camp1', name: 'Rook' }))).toBe('invalid')
    expect(await code(as('9').rsvp('s1', { intent: 'in' }))).toBe('not_found')
    expect(await code(as('2').rsvp('s1', { intent: 'late' as 'in' }))).toBe('invalid')
    expect(await code(as('2').rsvp('s1', { intent: 'in', note: 'x'.repeat(501) }))).toBe('invalid')
    expect(await code(as('9').character('c1', rook))).toBe('forbidden')
    expect(await code(as('1').character('c1', rook))).toBe('forbidden')
    expect(await code(as('2').character('c1', { name: ' ' }))).toBe('invalid')
    expect(await code(as('2').character('c1', { ...rook, sheetUrl: 'rook' }))).toBe('invalid')
    const spaced = { ...rook, sheetUrl: 'https://my sheet' }
    expect(await code(as('2').character('c1', spaced))).toBe('invalid')
    const long = { siteCampaignId: 'camp1', name: 'R'.repeat(101) }
    expect(await code(as('1').siteCampaign(long))).toBe('invalid')
    expect([state.seats, state.stops, state.characters, state.asked]).toEqual([[], [], [], []])
    expect(state.intents.size).toBe(0)
  })

  test('hides a members-only table until the person is seated', async () => {
    const { binding, state } = fakeKith()
    state.membersOnly = true
    expect((await kithGateway(binding, '2').campaign('c1')).member).toBe(true)
    const kith = kithGateway(binding, '9')
    expect(await managedTable(kith, 'c1')).toBeNull()
    await kith.seat('c1', { invited: true })
    expect(await managedTable(kith, 'c1')).toMatchObject({ member: true })
    expect((await kith.roster('c1')).roster.map(s => s.person?.id)).toEqual(['1', '2', '9'])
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
