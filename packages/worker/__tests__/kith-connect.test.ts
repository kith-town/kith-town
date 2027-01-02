import { describe, expect, spyOn, test } from 'bun:test'
import type { KithClient } from '@kithtown/client'
import { seedAccounts } from '../src/d1/testing'
import {
  answerCampaigns,
  CampaignRefusal,
  type CampaignSite,
  type KithCaller,
  type KithSiteProps,
  kithCampaigns,
  kithEntrypoint
} from '../src/kith/index'
import { outOfSession } from '../src/kith/out'
import { copyOf, GM, OTHER, PLAYER, person, site } from './kith-site'

const ORIGIN = 'https://site.example'
const gia: KithCaller = { accountId: 'gm', discordId: GM, name: 'Gia' }
const pat: KithCaller = { accountId: 'player', discordId: PLAYER, name: 'Pat' }
const oz: KithCaller = { accountId: 'oz', discordId: OTHER, name: 'Oz' }

/** The smallest site, its pages' asks over HTTP. `linked`: its GM said yes to Kith. */
async function pages(more: Partial<CampaignSite> = {}, linked = true) {
  const here = site()
  seedAccounts(here.sql, { accountId: 'oz', discordId: OTHER, name: 'Oz' })
  const own: CampaignSite = { ...here.own, ...more }
  const campaigns = kithCampaigns(own)
  if (linked) await campaigns.look(gia, { link: true })
  const ask = async (me: KithCaller | null, ask: string, body?: unknown, origin = ORIGIN) => {
    const [method = '', path = ''] = ask.split(' ')
    const answer = await answerCampaigns(
      new Request(`${ORIGIN}/api/campaigns/${path}`, {
        method,
        headers: { origin, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      }),
      {
        campaigns,
        path: '/api/campaigns',
        me,
        async show(id, { accountId }) {
          const campaign = await own.read(id)
          return campaign && { id, ...campaign, runs: campaign.gm === accountId }
        },
        list: async ({ accountId }) => ({
          ids: await here.sql.all(
            'select id from campaigns where gm = ? or id in (select id from seats where account_id = ?)',
            accountId,
            accountId
          )
        })
      }
    )
    if (answer === null) return null
    return { status: answer.status, said: answer.status === 204 ? null : await answer.json() }
  }
  const started = async () => {
    await ask(gia, 'POST start/', { id: 'g1', name: 'Mine' })
    return here.kith.state.copy?.invite ?? ''
  }
  return { ...here, own, campaigns, ask, started }
}

describe('a site’s campaigns over HTTP', () => {
  test('what is not a campaign’s is the site’s own to answer', async () => {
    const { campaigns, ask, started } = await pages()
    await started()
    const routes = { campaigns, path: '/api/campaigns', me: gia, show: async () => null }
    expect(await answerCampaigns(new Request(`${ORIGIN}/api/sheets/`), routes)).toBeNull()
    expect(await answerCampaigns(new Request(`${ORIGIN}/api/campaigns/`), routes)).toBeNull()
    expect(await ask(gia, 'POST ', {})).toBeNull()
    expect(await ask(gia, 'GET row-g1/socket/')).toBeNull()
  })

  test('a change comes from the site’s own page, by somebody signed in', async () => {
    const { ask } = await pages()
    expect(await ask(gia, 'POST start/', {}, 'https://evil.example')).toMatchObject({ status: 403 })
    expect(await ask(null, 'POST start/', {})).toMatchObject({ status: 401 })
    expect(await ask(null, 'GET ')).toMatchObject({ status: 401 })
  })

  test('starting one takes a linked account, a name, and Kith', async () => {
    const { ask, kith } = await pages({}, false)
    const start = (body: object) => ask(gia, 'POST start/', body)
    expect(await start({ name: 'Mine' })).toMatchObject({ status: 403 })
    expect((await start({ link: true }))?.said).toMatchObject({ linked: true })
    expect((await ask(gia, 'GET start/'))?.said).toMatchObject({ linked: true, away: false })
    expect(await start({ name: '  ' })).toMatchObject({ status: 400 })
    expect(await start({ id: '../x', name: 'Mine' })).toMatchObject({ status: 400 })
    kith.state.up = false
    expect(await start({ name: 'Mine' })).toMatchObject({
      status: 503,
      said: { errorMessage: expect.stringContaining('is down') }
    })
    kith.state.up = true
    expect(await start({ id: 'g1', name: 'Mine' })).toMatchObject({
      status: 200,
      said: { id: 'row-g1', name: 'Mine', runs: true }
    })
    expect(kith.state.copy).toMatchObject({ siteCampaignId: 'g1', name: 'Mine' })
  })

  test('one picked on Kith keeps its name there', async () => {
    const { ask } = await pages()
    const made = await ask(gia, 'POST start/', { id: 'g1', kithCampaignId: 'c1' })
    expect(made?.said).toMatchObject({ name: 'The Hollow Crown' })
  })

  test('an invite is read by anybody, and joined once', async () => {
    const { ask, started, kith } = await pages()
    const invite = await started()
    const read = (me: KithCaller | null) => ask(me, `GET join/${invite}/`)
    expect((await read(null))?.said).toEqual({ name: 'Mine', gmName: 'Gia', joined: false })
    expect((await ask(pat, 'POST join/', { invite }))?.said).toMatchObject({ players: ['player'] })
    expect((await read(pat))?.said).toMatchObject({ joined: true })
    const asked = kith.state.changes.length
    expect((await ask(pat, 'POST join/', { invite }))?.status).toBe(200)
    expect((await ask(gia, 'POST join/', { invite }))?.status).toBe(200)
    expect(kith.state.changes).toHaveLength(asked)
    expect(await ask(oz, 'POST join/', { invite: 'nope' })).toMatchObject({ status: 404 })
    expect(await ask(null, 'GET join/nope/')).toMatchObject({ status: 404 })
  })

  test('only its GM renames it, hands it over, takes somebody off or makes a new invite', async () => {
    const { ask, started, own, kith } = await pages()
    const invite = await started()
    for (const me of [pat, oz]) await ask(me, 'POST join/', { invite })
    for (const [what, body] of [
      ['PUT row-g1/name/', { name: 'Theirs' }],
      ['PUT row-g1/gm/', { accountId: 'player' }],
      ['POST row-g1/invite/', undefined],
      ['DELETE row-g1/seats/oz/', undefined]
    ] as const)
      expect(await ask(pat, what, body)).toMatchObject({ status: 403 })

    expect((await ask(gia, 'PUT row-g1/name/', { name: ' Iron Coast ' }))?.said).toMatchObject({
      name: 'Iron Coast'
    })
    expect(await ask(gia, 'PUT row-g1/name/', { name: ' ' })).toMatchObject({ status: 400 })
    await ask(gia, 'POST row-g1/invite/')
    expect(kith.state.copy?.invite).not.toBe(invite)
    expect(await ask(null, `GET join/${invite}/`)).toMatchObject({ status: 404 })
    expect(await ask(gia, 'DELETE row-g1/seats/oz/')).toMatchObject({ status: 204 })
    expect((await own.read('row-g1'))?.players).toEqual(['player'])
    expect(await ask(gia, 'PUT row-g1/gm/', { accountId: 'oz' })).toMatchObject({ status: 409 })
    expect((await ask(gia, 'PUT row-g1/gm/', { accountId: 'player' }))?.said).toMatchObject({
      gm: 'player',
      players: ['gm'],
      runs: false
    })
  })

  test('a player leaves, its GM deletes it, and nobody else sees it', async () => {
    const { ask, started, kith, did } = await pages()
    const invite = await started()
    await ask(pat, 'POST join/', { invite })
    expect(await ask(oz, 'GET row-g1/')).toMatchObject({ status: 404 })
    expect(await ask(oz, 'DELETE row-g1/')).toMatchObject({ status: 404 })
    expect(await ask(pat, 'DELETE row-g1/')).toMatchObject({ status: 204 })
    expect(await ask(pat, 'GET row-g1/')).toMatchObject({ status: 404 })
    expect(did).not.toContain('end row-g1')
    expect(await ask(gia, 'DELETE row-g1/')).toMatchObject({ status: 204 })
    expect(kith.state.changes.at(-1)?.body).toEqual({ change: 'delete' })
    expect(did).toContain('end row-g1')
    expect(await ask(gia, 'GET row-g1/')).toMatchObject({ status: 404 })
  })

  test('who joined on Kith first is listed in it as they sign in', async () => {
    const { ask, started, sql, calls, kith } = await pages()
    await started()
    const zed = '400000000000000004'
    const number = (kith.state.copy?.number ?? 0) + 1
    const players = [person(zed, 'Zed')]
    await calls.campaign({ ...copyOf(kith.state.copy ?? {}), number, players })
    seedAccounts(sql, { accountId: 'zed', discordId: zed, name: 'Zed' })
    const listed = await ask({ accountId: 'zed', discordId: zed, name: 'Zed' }, 'GET ')
    expect(listed?.said).toEqual({ ids: [{ id: 'row-g1' }] })
  })

  test('a player with no account here yet comes off it at once', async () => {
    const later: Promise<unknown>[] = []
    const { campaigns, started, calls, kith } = await pages({ waitUntil: work => later.push(work) })
    await started()
    await Promise.all(later)
    const zed = person('400000000000000004', 'Zed')
    const number = (kith.state.copy?.number ?? 0) + 1
    const copy = { ...copyOf(kith.state.copy ?? {}), number, players: [zed] }
    kith.state.copy = copy
    await calls.campaign(copy)
    expect(await campaigns.waiting('row-g1')).toEqual([{ person: zed.person, name: 'Zed' }])
    await campaigns.remove(gia, 'row-g1', zed.person)
    expect(await campaigns.waiting('row-g1')).toEqual([])
    await Promise.all(later)
  })

  test('a hidden one is its GM’s to delete, and not there for its players', async () => {
    const { ask, campaigns, started, calls, kith, did } = await pages()
    await ask(pat, 'POST join/', { invite: await started() })
    await expect(campaigns.end(pat, 'row-g1')).rejects.toMatchObject({ code: 'notGm' })
    const number = (kith.state.copy?.number ?? 0) + 1
    await calls.campaign({ ...copyOf(kith.state.copy ?? {}), number, shown: false })
    await expect(campaigns.end(pat, 'row-g1')).rejects.toMatchObject({ code: 'missing' })
    await campaigns.end(gia, 'row-g1')
    expect(did).toContain('end row-g1')
  })

  test('its Kith side: the next session, the safety tools and the wiki', async () => {
    const { ask, started, kith } = await pages()
    await started()
    expect((await ask(gia, 'GET row-g1/kith/'))?.said).toMatchObject({
      campaignId: 'c1',
      table: { next: { sessionId: 's1' } }
    })
    const answer = (body: object) => ask(gia, 'PUT row-g1/kith/answer/', body)
    expect((await answer({ sessionId: 's1', intent: 'in' }))?.said).toMatchObject({
      table: { next: { myIntent: 'in' } }
    })
    expect(await answer({ sessionId: 's1', intent: 'perhaps' })).toMatchObject({ status: 400 })
    expect(await answer({ sessionId: 's9', intent: 'in' })).toMatchObject({ status: 409 })
    const line = { act: 'add', kind: 'line', body: 'Spiders' }
    expect((await ask(gia, 'POST row-g1/kith/safety/', line))?.said).toMatchObject({
      safety: { lines: [{ body: 'Spiders' }] }
    })
    expect(await ask(gia, 'POST row-g1/kith/safety/', {})).toMatchObject({ status: 400 })
    expect((await ask(gia, 'POST row-g1/kith/wiki/', { act: 'list' }))?.said).toMatchObject({
      wiki: { pages: [] }
    })
    kith.state.up = false
    expect((await ask(gia, 'GET row-g1/kith/'))?.said).toEqual({
      campaignId: 'c1',
      table: null,
      why: 'away'
    })
  })

  test('its GM links one that was the site’s own', async () => {
    const { ask, add, kith, sql } = await pages({}, false)
    const id = await add('g1', 'gm', ['player'])
    expect(await ask(pat, `POST ${id}/kith/link/`, {})).toMatchObject({ status: 403 })
    kith.state.up = false
    expect(await ask(gia, `POST ${id}/kith/link/`, {})).toMatchObject({ status: 503 })
    kith.state.up = true
    // Kith has never seen its GM: ready there, and linked as they sign in.
    kith.state.met = false
    expect((await ask(gia, `POST ${id}/kith/link/`, {}))?.said).toEqual({
      campaignId: null,
      table: null,
      why: 'setup',
      signIn: true
    })
    kith.state.up = false
    expect(await ask(gia, `POST ${id}/kith/link/`, {})).toMatchObject({ status: 503 })
    expect(await sql.first('select asked_id from kith_campaigns')).toEqual({ asked_id: 'c1' })
    kith.state.up = true
    kith.state.met = true
    expect((await ask(gia, `POST ${id}/kith/link/`, {}))?.said).toMatchObject({
      campaignId: 'c1',
      table: { campaignId: 'c1' }
    })
    expect((await ask(gia, 'GET start/'))?.said).toMatchObject({ linked: true })
  })

  test('its GM links one again that was taken off Kith', async () => {
    const { ask, add, sql } = await pages()
    const id = await add('g1')
    await sql.run("insert into kith_campaigns (id, taken_off) values (?, 'c0')", id)
    expect((await ask(gia, `GET ${id}/kith/`))?.said).toMatchObject({ off: true })
    expect((await ask(gia, `POST ${id}/kith/link/`, {}))?.said).toMatchObject({ campaignId: 'c1' })
  })

  test('the header counts what waits on them, here and on Kith', async () => {
    const { ask, campaigns, kith } = await pages()
    const item = {
      id: 'recap:s1',
      title: 'Write it up',
      campaign: 'Mine',
      at: 5,
      url: 'https://kith.town/inbox'
    }
    kith.state.waiting.set(GM, [item])
    expect((await ask(gia, 'GET waiting/'))?.said).toEqual({
      account: gia.accountId,
      items: [item],
      edits: []
    })
    expect((await ask(pat, 'GET waiting/'))?.said).toEqual({
      account: pat.accountId,
      items: [],
      edits: []
    })
    expect(await ask(null, 'GET waiting/')).toMatchObject({ status: 401 })
    const edit = { id: 'c1', name: 'Wren', at: 7, href: '/characters/c1/' }
    const routes = {
      campaigns,
      path: '/api/campaigns',
      me: gia,
      show: async () => null,
      edits: async () => [edit]
    }
    kith.state.up = false
    const url = `${ORIGIN}/api/campaigns/waiting/`
    const away = spyOn(console, 'warn').mockImplementation(() => {})
    const answer = await answerCampaigns(new Request(url), routes)
    expect(await answer?.json()).toEqual({ account: gia.accountId, items: [], edits: [edit] })
    expect(away).toHaveBeenCalledTimes(1)
    away.mockRestore()
    kith.state.up = true
    const failed = spyOn(console, 'error').mockImplementation(() => {})
    const edits = () => Promise.reject(new Error('no table'))
    const other = await answerCampaigns(new Request(url), { ...routes, edits })
    expect(await other?.json()).toEqual({ account: gia.accountId, items: [item], edits: [] })
    expect(failed).toHaveBeenCalledTimes(1)
    failed.mockRestore()
  })

  test('a player says how they hear about sessions', async () => {
    const { ask, add, started } = await pages()
    const own = await add('g0', 'gm', ['player'])
    expect((await ask(pat, `GET ${own}/kith/hearing/`))?.said).toEqual({ hearing: null })
    await ask(pat, 'POST join/', { invite: await started() })
    const hearing = 'row-g1/kith/hearing/'
    expect((await ask(pat, `GET ${hearing}`))?.said).toEqual({
      hearing: { by: null, answered: false, address: null, discord: true }
    })
    expect(await ask(pat, `PUT ${hearing}`, {})).toMatchObject({ status: 400 })
    // No address yet: it is kept, and the page asks for one.
    expect((await ask(pat, `PUT ${hearing}`, { by: 'email' }))?.said).toMatchObject({
      hearing: { by: 'email', answered: false }
    })
    expect((await ask(pat, `PUT ${hearing}`, { by: 'here' }))?.said).toMatchObject({
      hearing: { by: 'here', answered: true }
    })
    expect(await ask(oz, `GET ${hearing}`)).toMatchObject({ status: 404 })
  })

  test('its GM asks who is out of the session being played', async () => {
    const { ask, add, campaigns, started, kith } = await pages()
    const own = await add('g0', 'gm', ['player'])
    expect((await ask(gia, `GET ${own}/kith/out/`))?.said).toEqual({ out: null })
    await ask(pat, 'POST join/', { invite: await started() })
    kith.state.intents.set(PLAYER, 'out').set(GM, 'out')
    // The next one is a week away.
    expect((await ask(gia, 'GET row-g1/kith/out/'))?.said).toEqual({ out: [] })
    expect(await ask(pat, 'GET row-g1/kith/out/')).toMatchObject({ status: 403 })
    const { table } = await campaigns.side(gia, 'row-g1')
    const { startsAt = 0, endsAt = 0 } = table?.next ?? {}
    const at = (now: number) => campaigns.out(gia, 'row-g1', now)
    expect(await at(startsAt - 3_601)).toEqual([])
    expect(await at(startsAt - 3_600)).toEqual(['player'])
    expect(await at(endsAt + 3 * 3_600 - 1)).toEqual(['player'])
    expect(await at(endsAt + 3 * 3_600)).toEqual([])
    kith.state.intents.set(PLAYER, 'maybe')
    expect(await at(startsAt)).toEqual([])
    kith.state.up = false
    await expect(at(startsAt)).rejects.toMatchObject({ code: 'unreachable' })
  })

  test('Kith is told once of a group a site saw play, and by whom', async () => {
    const { ask, add, campaigns, started, kith } = await pages()
    const play = { startsAt: 100_000, endsAt: 110_000, who: ['gm', 'player', 'nobody'] }
    await add('g0', 'gm', ['player'])
    expect(await campaigns.played('g0', play)).toBe('alone')
    await ask(pat, 'POST join/', { invite: await started() })
    expect(await campaigns.played('row-g1', { ...play, who: ['nobody'] })).toBe('alone')
    kith.state.up = false
    expect(await campaigns.played('row-g1', play)).toBe('away')
    kith.state.up = true
    expect(await campaigns.played('row-g1', play)).toBe('told')
    expect(await campaigns.played('row-g1', play)).toBe('told')
    expect(kith.state.played).toEqual([
      { startsAt: 100_000, endsAt: 110_000, people: [`p${GM}`, `p${PLAYER}`] }
    ])
    // Kith let it go: there is nothing to try again.
    kith.state.copy = null
    expect(await campaigns.played('row-g1', play)).toBe('alone')
  })

  test('its page has what Kith says of the last session', async () => {
    const { ask, campaigns, started, kith } = await pages()
    await started()
    expect((await campaigns.side(gia, 'row-g1')).table?.after).toBeUndefined()
    const after = {
      sessionId: 's0',
      number: 3,
      title: null,
      startsAt: 100_000,
      recap: null,
      url: 'https://kith.town/campaigns/c1/sessions#past-s0',
      writeUrl: 'https://kith.town/campaigns/c1/sessions/s0',
      dateUrl: null,
      next: null
    }
    kith.state.after = after
    expect((await ask(gia, 'GET row-g1/kith/'))?.said).toMatchObject({ table: { after } })
  })

  test('a session that runs late is asked about by its past', async () => {
    const { ask, started, kith, sql, own } = await pages()
    await ask(pat, 'POST join/', { invite: await started() })
    const { copy } = kith.state
    if (copy === null) throw new Error('not linked')
    const client = (state: string) =>
      ({
        campaignTable: async () => ({
          campaign: { id: 'c1', listing: { name: 'Mine', state: 'RUNNING' } },
          sessions: {
            underway: null,
            upcoming: [],
            past: [{ sessionId: 's1', startsAt: 100_000, recaps: [] }]
          }
        }),
        session: async () => ({
          state,
          startsAt: 100_000,
          endsAt: 110_000,
          attendance: [{ person: { id: `p${PLAYER}` }, intent: 'out' }]
        })
      }) as unknown as KithClient
    const out = (state: string) => outOfSession(client(state), sql, copy, own.naming, 112_000)
    expect(await out('PLAYED')).toEqual(['player'])
    expect(await out('CANCELLED')).toEqual([])
  })

  test('a session played while still on hold counts, and a refusal is no empty answer', async () => {
    const { ask, started, kith, sql, own } = await pages()
    await ask(pat, 'POST join/', { invite: await started() })
    const { copy } = kith.state
    if (copy === null) throw new Error('not linked')
    const when = { startsAt: 100_000, endsAt: 110_000 }
    const sessions = { underway: null, held: { sessionId: 's1', ...when }, upcoming: [], past: [] }
    const client = {
      campaignTable: async () => ({
        campaign: { id: 'c1', listing: { name: 'Mine', state: 'RUNNING' } },
        sessions
      }),
      session: async () => ({
        state: 'JEOPARDY',
        ...when,
        attendance: [{ person: { id: `p${PLAYER}` }, intent: 'out' }]
      })
    } as unknown as KithClient
    expect(await outOfSession(client, sql, copy, own.naming, 101_000)).toEqual(['player'])
    const no = Object.assign(new Error('No.'), { code: 'forbidden' })
    const refusing = { campaignTable: () => Promise.reject(no) } as unknown as KithClient
    await expect(outOfSession(refusing, sql, copy, own.naming, 101_000)).rejects.toMatchObject({
      status: 403
    })
  })

  test('who pressed the stop sign is unsaid once they leave on Kith', async () => {
    const { ask, campaigns, started, kith } = await pages()
    await ask(pat, 'POST join/', { invite: await started() })
    await ask(pat, 'POST row-g1/stop/')
    expect((await ask(gia, 'GET row-g1/stop/'))?.said).toMatchObject({ stop: { by: 'Pat' } })
    const { copy } = kith.state
    if (copy === null) throw new Error('not linked')
    const gone = copyOf({ ...copy, number: copy.number + 1, players: [] })
    await campaigns.calls({ caller: 'kith' }, 'account/').campaign(gone)
    const seen = (await ask(gia, 'GET row-g1/stop/'))?.said
    expect(seen).toMatchObject({ stop: { mine: false, mayLift: true } })
    expect(seen).not.toHaveProperty('stop.by')
  })

  test('a campaign never takes an id that is an address of its own', async () => {
    const { ask } = await pages()
    for (const id of ['start', 'join'])
      expect(await ask(gia, 'POST start/', { id, name: 'X' })).toMatchObject({ status: 400 })
  })

  test('the stop sign is up for everybody, and comes down for whoever pressed it or the GM', async () => {
    const { ask, started, kith, campaigns } = await pages()
    const invite = await started()
    for (const me of [pat, oz]) await ask(me, 'POST join/', { invite })
    const pressed = (await ask(pat, 'POST row-g1/stop/'))?.said as { stop: { at: number } }
    expect(pressed.stop).toMatchObject({ mine: true, mayLift: true })
    expect(kith.state.stopsUp.size).toBe(1)
    expect((await ask(oz, 'GET row-g1/stop/'))?.said).toEqual({
      stop: { at: pressed.stop.at, mine: false, mayLift: false }
    })
    expect((await ask(gia, 'GET row-g1/stop/'))?.said).toMatchObject({ stop: { by: 'Pat' } })
    expect(await ask(oz, `DELETE row-g1/stop/?at=${pressed.stop.at}`)).toMatchObject({
      status: 403
    })
    expect((await ask(gia, `DELETE row-g1/stop/?at=${pressed.stop.at}`))?.said).toEqual({
      stop: null
    })
    expect(kith.state.stopsUp.size).toBe(0)

    // Pressed on Kith, and taken down there.
    const calls = campaigns.calls({ caller: 'kith' }, 'account/')
    const press = { id: 'k1', by: { discordId: PLAYER }, name: 'Pat', gms: [{ discordId: GM }] }
    const rev = Date.now()
    await calls.stopped({ kithCampaignId: 'c1', rev, up: [press] } as never)
    expect((await ask(oz, 'GET row-g1/stop/'))?.said).toMatchObject({ stop: { mine: false } })
    await calls.stopped({ kithCampaignId: 'c1', rev: rev + 1, up: [] })
    expect((await ask(oz, 'GET row-g1/stop/'))?.said).toEqual({ stop: null })
  })

  test('a site with live rooms answers its own stop sign', async () => {
    const { ask, started } = await pages({ stops: { hear: async () => [] } })
    await started()
    expect(await ask(gia, 'GET row-g1/stop/')).toBeNull()
  })
})

describe('a site’s campaigns', () => {
  test('one Kith doesn’t keep is the site’s own, its invites too', async () => {
    const followed: (string | null)[] = []
    const invites = new Map([['mine1', 'row-g1']])
    const { own, campaigns, add, kith, sql } = await pages({
      kith: undefined,
      invites: {
        of: async code => invites.get(code) ?? null,
        code: async () => 'mine1',
        renew: async id => {
          invites.clear()
          invites.set('mine2', id)
          return 'mine2'
        },
        async seat(id, { accountId }, code) {
          followed.push(code)
          await sql.run('insert into seats values (?, ?) on conflict do nothing', id, accountId)
        }
      }
    })
    const id = await add('g1')
    expect(await campaigns.invite(gia, id)).toBe('mine1')
    expect(await campaigns.join(pat, 'mine1')).toEqual({ id, joined: true })
    expect(followed).toEqual(['mine1'])
    expect(await campaigns.newInvite(gia, id)).toBe('mine2')
    await expect(campaigns.join(oz, 'mine1')).rejects.toMatchObject({ code: 'badInvite' })
    await campaigns.rename(gia, id, 'Iron Coast')
    await campaigns.handOver(gia, id, 'player')
    expect(await own.read(id)).toMatchObject({ name: 'Iron Coast', gm: 'player', players: ['gm'] })
    await campaigns.leave(gia, id)
    await campaigns.end(pat, id)
    expect(await own.read(id)).toBeNull()
    expect(kith.state.changes).toEqual([])
  })

  test('refuses in the site’s words, and by what it calls a GM', async () => {
    const { campaigns, add } = await pages({
      runner: 'Mediator',
      words: { gmStays: 'You run it.' }
    })
    const id = await add('g1', 'gm', ['player'])
    const why = async (work: Promise<unknown>) =>
      work.then(
        () => null,
        (error: unknown) => (error instanceof CampaignRefusal ? error.message : error)
      )
    expect(await why(campaigns.rename(pat, id, 'Theirs'))).toBe('Only the Mediator can do that')
    expect(await why(campaigns.leave(gia, id))).toBe('You run it.')
  })

  test('one that ended on Kith lets a player off here alone, for good', async () => {
    const { campaigns, started, kith, own } = await pages()
    await campaigns.join(pat, await started())
    const calls = campaigns.calls({ caller: 'kith' }, 'account/')
    const { copy } = kith.state
    if (copy === null) throw new Error('not linked')
    await calls.campaign({ ...copy, number: copy.number + 1, state: 'ended' })
    const asked = kith.state.changes.length
    await campaigns.leave(pat, 'row-g1')
    expect(kith.state.changes).toHaveLength(asked)
    await calls.campaign({ ...copy, number: copy.number + 2, state: 'ended' })
    expect((await own.read('row-g1'))?.players).toEqual([])
  })

  test('an account that goes hands on what it runs, and leaves the rest', async () => {
    const { campaigns, started, own, add } = await pages()
    await campaigns.join(pat, await started())
    const alone = await add('g2')
    const played = await add('g3', 'oz', ['gm'])
    await campaigns.closeAccount(gia, ['row-g1', alone, played])
    expect(await own.read('row-g1')).toMatchObject({ gm: 'player', players: [] })
    expect(await own.read(alone)).toBeNull()
    expect(await own.read(played)).toMatchObject({ gm: 'oz', players: [] })
  })

  test('an account stays while Kith can’t take what it runs', async () => {
    const { campaigns, started, own, kith } = await pages()
    await campaigns.join(pat, await started())
    kith.state.up = false
    const quiet = spyOn(console, 'warn').mockImplementation(() => {})
    await expect(campaigns.closeAccount(gia, ['row-g1'])).rejects.toBeInstanceOf(CampaignRefusal)
    quiet.mockRestore()
    expect(await own.read('row-g1')).toMatchObject({ gm: 'gm' })
  })
})

describe('the class Kith calls', () => {
  class Base {
    constructor(
      readonly ctx: { props?: KithSiteProps; waitUntil(work: Promise<unknown>): void },
      readonly env: { site: CampaignSite }
    ) {}
  }
  class KithSite extends kithEntrypoint(Base, (env: { site: CampaignSite }) => ({
    campaigns: kithCampaigns(env.site),
    accountPage: 'https://site.example/account/'
  })) {}

  test('answers Kith’s binding alone', async () => {
    const { own } = await pages()
    const as = (props: KithSiteProps) => new KithSite({ props, waitUntil() {} }, { site: own })
    const somebody = { discordId: GM } as never
    expect(await as({ caller: 'kith' }).account(somebody)).toMatchObject({ held: true })
    await expect((async () => as({}).account(somebody))()).rejects.toThrow('not_kith')
  })

  test('says a site’s own refusal to Kith’s GM', async () => {
    const make = async () => {
      throw new CampaignRefusal('full', 'You have 50 campaigns')
    }
    const { own } = await pages({ make })
    const entry = new KithSite({ props: { caller: 'kith' }, waitUntil() {} }, { site: own })
    const ask = { kithCampaignId: 'c9', name: 'Theirs', gm: person(GM) }
    expect(await entry.link(ask)).toEqual({ ok: false, refusal: 'You have 50 campaigns' })
  })
})
