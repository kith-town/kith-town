import { describe, expect, it, spyOn } from 'bun:test'
import type { CampaignCopy, CampaignPerson } from '@kithtown/client'
import { fakeKith } from '@kithtown/client/testing'
import {
  type CampaignSite,
  type CampaignToKeep,
  KITH_CAMPAIGNS_SQL,
  type KithSiteProps,
  kithCampaigns,
  notAwaySql,
  waitingOn
} from '@kithtown/worker/kith'
import { HAND_OFF_TIE_SQL, SIGN_IN_SQL, type Sql } from '../src/d1'
import { seedAccounts, testDatabase } from '../src/d1/testing'

const GM = '100000000000000001'
const PLAYER = '200000000000000002'
const OTHER = '300000000000000003'
const KITH: KithSiteProps = { caller: 'kith' }
const CHANNEL = { guildId: 'g', channelId: 'ch1' }

/** `sql`, each read and write a trip there and back: those asked at once go as one. */
function inTrips(sql: Sql, trips: { made: number }): Sql {
  let going: Promise<void> | undefined
  const trip = () => {
    going ??= new Promise(resolve => {
      setTimeout(() => {
        trips.made++
        going = undefined
        resolve()
      }, 1)
    })
    return going
  }
  return {
    run: async (...asked) => (await trip(), sql.run(...asked)),
    first: async <Row>(...asked: Parameters<Sql['first']>) => (
      await trip(), sql.first<Row>(...asked)
    ),
    all: async <Row>(...asked: Parameters<Sql['all']>) => (await trip(), sql.all<Row>(...asked))
  }
}

/** A site as small as one can be: campaigns and seats in its database, its key not the address's. */
function site({
  max = 10,
  ...more
}: {
  max?: number
  waitUntil?: (work: Promise<unknown>) => void
} = {}) {
  const sql = testDatabase({
    sql: [
      SIGN_IN_SQL,
      HAND_OFF_TIE_SQL,
      KITH_CAMPAIGNS_SQL,
      `create table campaigns (id text primary key, address text unique, name text, gm text, gone integer default 0);
       create table seats (id text, account_id text, primary key (id, account_id));
       create table channels (channel_id text, id text, kith integer, primary key (channel_id, id));`
    ]
  })
  seedAccounts(
    sql,
    { accountId: 'gm', discordId: GM, name: 'Gia' },
    { accountId: 'player', discordId: PLAYER, name: 'Pat' }
  )
  const kith = fakeKith({ gm: GM, players: [PLAYER] })
  const did: string[] = []
  const trips = { made: 0 }
  /** Channels the site's bot can't see just now. */
  const away = new Set<string>()
  const kept: CampaignToKeep[] = []
  const own: CampaignSite = {
    ...more,
    sql: { ...sql, ...inTrips(sql, trips) },
    naming: { trusts: 'kith', centralNames: true },
    kith: kith.binding,
    takes: 5,
    nameMax: 80,
    url: id => `https://site.example/campaigns/${id}/`,
    async read(id) {
      const row = await sql.first<{ address: string; name: string; gm: string }>(
        'select address, name, gm from campaigns where id = ? and gone = 0',
        id
      )
      if (row === null) return null
      const players = await sql.all<{ account_id: string }>(
        'select account_id from seats where id = ? order by rowid',
        id
      )
      return {
        siteCampaignId: row.address,
        name: row.name,
        gm: row.gm,
        players: players.map(p => p.account_id)
      }
    },
    async find(address) {
      const row = await sql.first<{ id: string }>(
        'select id from campaigns where address = ? and gone = 0',
        address
      )
      return row?.id ?? null
    },
    async full(accountId) {
      const row = await sql.first<{ n: number }>(
        'select count(*) as n from campaigns where gm = ?',
        accountId
      )
      return (row?.n ?? 0) >= max ? 'Too many' : null
    },
    async make({ siteCampaignId, name, gm }) {
      await sql.run(
        'insert into campaigns (id, address, name, gm) values (?, ?, ?, ?) on conflict do nothing',
        `row-${siteCampaignId}`,
        siteCampaignId,
        name,
        gm.accountId
      )
      return own.find(siteCampaignId, [])
    },
    async keep(id, campaign) {
      kept.push(campaign)
      const { newest, name, gm, players, goes } = campaign
      await sql.run(
        `update campaigns set name = ?, gm = ? where id = ? and ${newest.sql}`,
        name,
        gm.accountId,
        id,
        ...newest.values
      )
      for (const { accountId } of [...goes, gm])
        await sql.run('delete from seats where id = ? and account_id = ?', id, accountId)
      for (const { accountId } of players)
        await sql.run('insert into seats values (?, ?) on conflict do nothing', id, accountId)
      return false
    },
    async handOver(id, to) {
      const row = await own.read(id)
      await sql.run('update campaigns set gm = ? where id = ?', to.accountId, id)
      await sql.run('delete from seats where id = ? and account_id = ?', id, to.accountId)
      await sql.run('insert into seats values (?, ?)', id, row?.gm ?? null)
      did.push(`handed ${id} to ${to.name}`)
    },
    newInvite: async id => void did.push(`invite ${id}`),
    hide: async id => void did.push(`hide ${id}`),
    show: async id => void did.push(`show ${id}`),
    shown: async id => void did.push(`shown ${id}`),
    letGo: async id => void did.push(`let go ${id}`),
    characters: async () => [{ accountId: 'player', name: 'Ash', sheetUrl: null }],
    channels: {
      async has(id, channelId) {
        const row = await sql.first(
          'select 1 as yes from channels where channel_id = ? and id = ?',
          channelId,
          id
        )
        return row !== null
      },
      async ofKith(id) {
        const row = await sql.first<{ channel_id: string }>(
          'select channel_id from channels where id = ? and kith = 1',
          id
        )
        return row?.channel_id ?? null
      },
      async bind(id, { channelId }) {
        if (away.has(channelId)) return false
        await sql.run('insert into channels values (?, ?, 1)', channelId, id)
        return true
      },
      unbind: (id, channelId) =>
        sql.run('delete from channels where id = ? and channel_id = ? and kith = 1', id, channelId)
    }
  }
  const campaigns = kithCampaigns(own)
  const add = async (address: string, gm = 'gm', players: string[] = []) => {
    await own.make({ siteCampaignId: address, name: 'Mine', gm: { accountId: gm, name: '' } })
    for (const one of players)
      await sql.run('insert into seats values (?, ?)', `row-${address}`, one)
    return `row-${address}`
  }
  return {
    sql,
    own,
    campaigns,
    kith,
    did,
    kept,
    away,
    add,
    trips,
    calls: campaigns.calls(KITH, 'account/')
  }
}

const person = (discordId: string, name = 'Kith name'): CampaignPerson => ({
  person: discordId,
  accountId: `k${discordId.slice(0, 1)}`,
  discordId,
  name,
  avatarUrl: null
})

const copyOf = (more: Partial<CampaignCopy> = {}): CampaignCopy => ({
  link: 'l1',
  number: 10,
  campaignId: 'c1',
  siteCampaignId: 'g1',
  name: 'Theirs',
  state: 'running',
  shown: true,
  gm: person(GM),
  players: [person(PLAYER)],
  invite: 'code1',
  channel: null,
  ...more
})

const quiet = async <T>(work: () => Promise<T>): Promise<T> => {
  const spies = (['warn', 'error'] as const).map(kind =>
    spyOn(console, kind).mockImplementation(() => {})
  )
  try {
    return await work()
  } finally {
    for (const spy of spies) spy.mockRestore()
  }
}

describe('a copy', () => {
  it('is written into the campaign, once', async () => {
    const { calls, campaigns, own, add, kept } = site()
    const id = await add('g1')
    expect(await calls.campaign(copyOf())).toEqual({ number: 10 })
    expect(await own.read(id)).toMatchObject({ name: 'Theirs', gm: 'gm', players: ['player'] })
    expect(kept[0]).toMatchObject({ joins: [{ accountId: 'player', name: 'Pat' }], goes: [] })
    expect(await calls.campaign(copyOf({ number: 9, name: 'Late' }))).toEqual({ number: 10 })
    expect(kept).toHaveLength(1)
    expect(await campaigns.held(id)).toMatchObject({ link: 'l1', number: 10, settled: 10 })
    expect(await campaigns.ofInvite('code1')).toBe(id)
  })

  it('is refused for a campaign that is deleted, or another GM’s', async () => {
    const { calls, add, sql } = site()
    await add('g1', 'player')
    expect(await calls.campaign(copyOf())).toEqual({ gone: true })
    await sql.run("update campaigns set gm = 'gm', gone = 1")
    expect(await calls.campaign(copyOf())).toEqual({ gone: true })
  })

  it('hands it to a new GM and takes players off, but nobody Kith can’t name', async () => {
    const { calls, own, add, sql, kept } = site()
    seedAccounts(sql, { accountId: 'ahead', discordId: 'pending:ada' })
    const id = await add('g1', 'gm', ['player', 'ahead'])
    await calls.campaign(copyOf())
    await calls.campaign(copyOf({ number: 11, gm: person(PLAYER), players: [] }))
    expect(await own.read(id)).toMatchObject({ gm: 'player', players: ['ahead'] })
    expect(kept.at(-1)?.goes).toEqual([{ accountId: 'gm', removed: false }])
  })

  it('waits for a player with no account here, who comes in as they sign in', async () => {
    const { calls, campaigns, own, add, sql } = site()
    const id = await add('g1')
    await calls.campaign(copyOf({ players: [person(OTHER, 'Oz')] }))
    expect(waitingOn(await campaigns.held(id))).toEqual([{ person: OTHER, name: 'Oz' }])
    seedAccounts(sql, { accountId: 'oz', discordId: OTHER })
    await campaigns.comeIn('oz')
    expect((await own.read(id))?.players).toEqual(['oz'])
    expect(waitingOn(await campaigns.held(id))).toEqual([])
  })

  it('of an ended campaign seats nobody who came off it here', async () => {
    const { calls, campaigns, own, add, sql } = site()
    const id = await add('g1', 'gm', ['player'])
    await calls.campaign(copyOf({ state: 'ended' }))
    await campaigns.cameOff(id, 'player')
    await sql.run('delete from seats')
    await calls.campaign(copyOf({ state: 'ended', number: 11 }))
    expect((await own.read(id))?.players).toEqual([])
    await calls.campaign(copyOf({ number: 12 }))
    expect((await own.read(id))?.players).toEqual(['player'])
    expect(await sql.all('select * from kith_players_off')).toEqual([])
  })

  it('ends the site’s own old invite only when Kith changes its own', async () => {
    const { calls, add, did } = site()
    await add('g1')
    await calls.campaign(copyOf())
    expect(did).toEqual([])
    await calls.campaign(copyOf({ number: 11, invite: 'code2' }))
    expect(did).toEqual(['invite row-g1'])
  })

  it('hides the campaign and shows it again', async () => {
    const { calls, campaigns, add, did, sql } = site()
    const id = await add('g1')
    await calls.campaign(copyOf({ shown: false }))
    expect(await campaigns.isAway(id)).toBe(true)
    expect(await sql.all(`select id from campaigns c where ${notAwaySql('c.id')}`)).toEqual([])
    expect(await campaigns.ofInvite('code1')).toBeNull()
    await calls.campaign(copyOf({ number: 11 }))
    expect(await campaigns.isAway(id)).toBe(false)
    expect(did).toEqual([`hide ${id}`, `show ${id}`, `shown ${id}`])
  })

  it('let go is not taken again when it comes late, nor asked for', async () => {
    const { calls, campaigns, add, kith } = site()
    const id = await add('g1')
    await calls.campaign(copyOf())
    await campaigns.letGo(id)
    expect(await campaigns.linkOf(id)).toBeNull()
    expect(await calls.campaign(copyOf({ number: 11 }))).toEqual({ gone: true })
    expect(await campaigns.link(id)).toBe('alone')
    expect(kith.state.asks).toEqual([])
    await calls.campaign(copyOf({ number: 12, link: 'l2' }))
    await campaigns.letGo(id, { again: true })
    expect(await quiet(() => campaigns.link(id, { retry: null }))).not.toBe('alone')
    expect(kith.state.asked).toHaveLength(1)
  })
})

describe('a database far away', () => {
  const crew = (n: number) => Array.from({ length: n }, (_, i) => `4000000000000000${10 + i}`)

  it('is asked as often for a campaign of eight as for one of two', async () => {
    const made = []
    for (const size of [2, 8]) {
      const { calls, add, sql, trips } = site()
      for (const discordId of crew(size))
        seedAccounts(sql, { accountId: `a${discordId}`, discordId })
      await add('g1')
      trips.made = 0
      await calls.campaign(copyOf({ players: crew(size).map(id => person(id)) }))
      made.push(trips.made)
    }
    expect(made[1]).toBe(made[0])
  })

  it('has somebody in before the rest of their join is written', async () => {
    const after: Promise<unknown>[] = []
    const { campaigns, own, add, kith, sql } = site({ waitUntil: work => void after.push(work) })
    seedAccounts(sql, { accountId: 'oz', discordId: OTHER })
    const id = await add('g1', 'gm', ['player'])
    await campaigns.link(id, { retry: null })
    await Promise.all(after.splice(0))
    const join = () => ({ change: 'join' }) as const
    expect(await campaigns.change(id, { viewer: OTHER }, join)).toBe('done')
    expect((await own.read(id))?.players).toContain('oz')
    const held = await campaigns.held(id)
    expect(held?.settled).toBeLessThan(held?.number ?? 0)
    await Promise.all(after)
    expect((await campaigns.held(id))?.settled).toBe(kith.state.copy?.number)
  })

  it('has the rest written by Kith’s next send when it failed', async () => {
    const after: Promise<unknown>[] = []
    const { campaigns, calls, own, add, kith, sql } = site({
      waitUntil: work => void after.push(work)
    })
    seedAccounts(sql, { accountId: 'oz', discordId: OTHER })
    const id = await add('g1', 'gm', ['player'])
    await campaigns.link(id, { retry: null })
    await Promise.all(after.splice(0))
    await sql.run('insert into kith_away values (?, 1)', kith.state.copy?.campaignId ?? '')
    const { show } = own
    own.show = async () => {
      throw new Error('room asleep')
    }
    await quiet(async () => {
      const join = () => ({ change: 'join' }) as const
      expect(await campaigns.change(id, { viewer: OTHER }, join)).toBe('done')
      await Promise.all(after)
    })
    if (show) own.show = show
    const { copy } = kith.state
    if (copy === null) throw new Error('not linked')
    expect((await campaigns.held(id))?.settled).toBeLessThan(copy.number)
    expect(await calls.campaign(copy)).toEqual({ number: copy.number })
    expect((await campaigns.held(id))?.settled).toBe(copy.number)
    expect(await campaigns.isAway(id)).toBe(false)
  })

  it('has a new invite working as soon as its GM is given it', async () => {
    const { campaigns, add, kith } = site({ waitUntil: () => {} })
    const id = await add('g1', 'gm', ['player'])
    await campaigns.link(id, { retry: null })
    const change = { change: 'new-invite', replaces: kith.state.copy?.invite ?? null } as const
    expect(await campaigns.change(id, { viewer: GM }, () => change)).toBe('done')
    expect(await campaigns.ofInvite(kith.state.copy?.invite ?? '')).toBe(id)
  })
})

describe('Kith’s channel', () => {
  it('is shared by two campaigns, and let go of by one alone', async () => {
    const { calls, add, sql } = site()
    await add('g1')
    await add('g2')
    const held = () => sql.all('select channel_id, id from channels order by id')
    await calls.campaign(copyOf({ channel: CHANNEL }))
    const second = { campaignId: 'c2', siteCampaignId: 'g2', link: 'l2', invite: 'code2' }
    await calls.campaign(copyOf({ ...second, channel: CHANNEL }))
    expect(await held()).toEqual([
      { channel_id: 'ch1', id: 'row-g1' },
      { channel_id: 'ch1', id: 'row-g2' }
    ])
    await calls.campaign(copyOf({ number: 11, channel: null }))
    expect(await held()).toEqual([{ channel_id: 'ch1', id: 'row-g2' }])
  })

  it('that can’t be bound is tried again after an hour', async () => {
    const { calls, add, sql, own, away } = site()
    await add('g1')
    away.add('ch1')
    await calls.campaign(copyOf({ channel: CHANNEL }))
    away.clear()
    await calls.campaign(copyOf({ number: 11, channel: CHANNEL }))
    expect(await sql.all('select * from channels')).toEqual([])
    await sql.run('update kith_campaigns set channel_tried_at = 0')
    await kithCampaigns(own).settle('row-g1')
    expect(await sql.all('select id from channels')).toEqual([{ id: 'row-g1' }])
  })

  it('is let go as Kith’s changes, so two campaigns may swap theirs', async () => {
    const { calls, add, sql } = site()
    await add('g1')
    await add('g2')
    const second = { campaignId: 'c2', siteCampaignId: 'g2', link: 'l2', invite: 'code2' }
    const other = { ...CHANNEL, channelId: 'ch2' }
    await calls.campaign(copyOf({ channel: CHANNEL }))
    await calls.campaign(copyOf({ ...second, channel: other }))
    await calls.campaign(copyOf({ number: 11, channel: other }))
    await calls.campaign(copyOf({ ...second, number: 11, channel: CHANNEL }))
    expect(await sql.all('select channel_id, id from channels order by channel_id')).toEqual([
      { channel_id: 'ch1', id: 'row-g2' },
      { channel_id: 'ch2', id: 'row-g1' }
    ])
  })

  it('stays a hidden campaign’s while another has it too', async () => {
    const { calls, add, sql } = site()
    await add('g1')
    await add('g2')
    await calls.campaign(copyOf({ channel: CHANNEL }))
    await calls.campaign(copyOf({ number: 11, channel: CHANNEL, shown: false }))
    const second = { campaignId: 'c2', siteCampaignId: 'g2', link: 'l2', invite: 'code2' }
    await calls.campaign(copyOf({ ...second, channel: CHANNEL }))
    await calls.campaign(copyOf({ number: 12, channel: CHANNEL }))
    expect(await sql.all('select id from channels order by id')).toEqual([
      { id: 'row-g1' },
      { id: 'row-g2' }
    ])
  })

  it('stays unbound once let go here, until Kith’s changes', async () => {
    const { calls, add, sql } = site()
    await add('g1')
    await calls.campaign(copyOf({ channel: CHANNEL }))
    await sql.run('delete from channels')
    await calls.campaign(copyOf({ number: 11, channel: CHANNEL }))
    expect(await sql.all('select * from channels')).toEqual([])
    await calls.campaign(copyOf({ number: 12, channel: { ...CHANNEL, channelId: 'ch2' } }))
    expect(await sql.all('select channel_id from channels')).toEqual([{ channel_id: 'ch2' }])
  })

  it('leaves one bound by hand as it is', async () => {
    const { calls, add, sql } = site()
    const id = await add('g1')
    await sql.run("insert into channels values ('ch1', ?, 0)", id)
    await calls.campaign(copyOf({ channel: CHANNEL }))
    await calls.campaign(copyOf({ number: 11, channel: null }))
    expect(await sql.all('select kith from channels')).toEqual([{ kith: 0 }])
  })
})

describe('KithSite.link', () => {
  const ask = { kithCampaignId: 'c1', name: 'Theirs', gm: person(GM) }

  it('makes one campaign, however often it is asked', async () => {
    const { calls, sql, campaigns } = site()
    const answers = await Promise.all([calls.link(ask), calls.link(ask)])
    const again = await calls.link(ask)
    expect(answers).toEqual([again, again])
    expect(again).toMatchObject({ ok: true, name: 'Theirs', takes: 5, players: [] })
    expect(await sql.all('select name from campaigns')).toEqual([{ name: 'Theirs' }])
    expect(await campaigns.linkedTo('c1')).toStartWith('row-')
  })

  it('makes another in place of one deleted here', async () => {
    const { calls, sql } = site()
    const first = await calls.link(ask)
    await sql.run('update campaigns set gone = 1')
    const second = await calls.link(ask)
    expect(second).toMatchObject({ ok: true })
    expect(second).not.toEqual(first)
  })

  it('links one its GM has, never over another link', async () => {
    const { calls, campaigns, add } = site()
    const id = await add('g1', 'gm', ['player'])
    const theirs = { ...ask, siteCampaignId: 'g1' }
    const answer = {
      ok: true as const,
      siteCampaignId: 'g1',
      name: 'Mine',
      url: 'https://site.example/campaigns/g1/',
      takes: 5,
      players: [{ person: PLAYER, name: 'Pat' }]
    }
    expect(await calls.link(theirs)).toEqual(answer)
    expect(await calls.link(theirs)).toEqual(answer)
    expect(await campaigns.linkOf(id)).toBe('c1')
    expect(await calls.link({ ...theirs, kithCampaignId: 'c2' })).toMatchObject({ ok: false })
    await add('g2')
    expect(await calls.link({ ...ask, siteCampaignId: 'g2' })).toMatchObject({ ok: false })
  })

  it('refuses in words, and throws while a campaign is being made', async () => {
    const { calls, sql, add } = site({ max: 1 })
    expect(await calls.link({ ...ask, siteCampaignId: 'none' })).toMatchObject({ ok: false })
    await sql.run(
      "insert into kith_starts values ('gm', 'c1', 'soon', 'Theirs', ?, null)",
      Date.now()
    )
    const soon = () => calls.link({ ...ask, siteCampaignId: 'soon' })
    expect(quiet(soon)).rejects.toThrow('link_failed')
    await add('g1')
    expect(await calls.link({ ...ask, kithCampaignId: 'c9' })).toEqual({
      ok: false,
      refusal: 'Too many'
    })
    await sql.run("insert into kith_campaigns (id, taken_off) values ('row-g1', 'c8')")
    for (const more of [{ siteCampaignId: 'g1' }, { kithCampaignId: 'c8' }])
      expect(await calls.link({ ...ask, ...more })).toEqual({
        ok: false,
        refusal: 'Its GM took that campaign off Kith.town'
      })
  })

  it('answers only Kith', async () => {
    const { campaigns } = site()
    const calls = campaigns.calls({}, 'account/')
    expect(calls.link(ask)).rejects.toThrow('not_kith')
    expect(calls.campaign(copyOf())).rejects.toThrow('not_kith')
    expect(calls.account(person(GM))).rejects.toThrow('not_kith')
  })
})

describe('handing a campaign over', () => {
  const who = { accountId: 'gm', viewer: GM }

  it('is Kith’s to do where it is linked, and its old GM plays in it', async () => {
    const { campaigns, own, add, kith, did } = site()
    const id = await add('g1', 'gm', ['player'])
    expect(await campaigns.link(id)).toBe('linked')
    expect(await campaigns.handOver(id, who, 'player')).toBeNull()
    expect(kith.state.changes.at(-1)?.body).toEqual({ change: 'hand-over', person: `p${PLAYER}` })
    expect(await own.read(id)).toMatchObject({ gm: 'player', players: ['gm'] })
    expect(did).toEqual([])
    // Theirs no more.
    expect(await campaigns.handOver(id, who, 'player')).toMatchObject({ status: 403 })
  })

  it('is not said to be done while the site still has the old GM', async () => {
    const { campaigns, own, add } = site()
    const id = await add('g1', 'gm', ['player'])
    await campaigns.link(id)
    const { keep } = own
    let fails = 2
    own.keep = (...args) => (fails-- > 0 ? Promise.reject(new Error('cut short')) : keep(...args))
    expect(await quiet(() => campaigns.handOver(id, who, 'player'))).toMatchObject({ status: 503 })
    // Its copy is held, so the next look at it finishes it.
    await campaigns.settle(id)
    expect((await own.read(id))?.gm).toBe('player')
  })

  it('changes nothing while Kith is away, or for somebody Kith can’t name', async () => {
    const { campaigns, own, add, kith, sql } = site()
    seedAccounts(sql, { accountId: 'ahead', discordId: 'pending:ada' })
    const id = await add('g1', 'gm', ['player', 'ahead'])
    await campaigns.link(id)
    expect(await campaigns.handOver(id, who, 'ahead')).toMatchObject({ why: 'refused' })
    kith.state.up = false
    expect(await quiet(() => campaigns.handOver(id, who, 'player'))).toMatchObject({ why: 'away' })
    expect((await own.read(id))?.gm).toBe('gm')
  })

  it('is the site’s own to do where Kith doesn’t keep it, and only to a player', async () => {
    const { campaigns, own, add, sql, did, kith } = site()
    const id = await add('g1', 'gm', ['player'])
    await sql.run("insert into kith_campaigns (id, asked_id) values (?, 'c5')", id)
    seedAccounts(sql, { accountId: 'oz', discordId: OTHER })
    expect(await campaigns.handOver(id, who, 'oz')).toMatchObject({ status: 409 })
    expect(await quiet(() => campaigns.handOver(id, who, 'player'))).toBeNull()
    expect(did).toEqual([`handed ${id} to Pat`])
    expect((await own.read(id))?.gm).toBe('player')
    expect(kith.state.gone).toHaveLength(1)
  })
})

describe('starting a campaign', () => {
  const who = { accountId: 'gm', viewer: GM }

  it('needs a linked account and Kith answering', async () => {
    const { campaigns, kith, own } = site()
    const start = () =>
      campaigns.start(who, { siteCampaignId: 'new1' }, async id =>
        own.make({ siteCampaignId: id, name: 'New', gm: { accountId: 'gm', name: '' } })
      )
    expect(start()).rejects.toMatchObject({ code: 'notLinked' })
    expect(await campaigns.look(who)).toMatchObject({ linked: false, away: false })
    expect(await campaigns.look(who, { link: true })).toMatchObject({ linked: true })
    expect(await start()).toBe('row-new1')
    kith.state.up = false
    expect(await quiet(() => campaigns.look(who))).toEqual({ linked: true, away: true, tables: [] })
    // The same press again finds the one it made, Kith away or not.
    expect(await start()).toBe('row-new1')
    await quiet(async () => {
      const other = campaigns.start(who, { siteCampaignId: 'new2' }, async id => id)
      expect(other).rejects.toMatchObject({ code: 'away' })
      await other.catch(() => undefined)
    })
  })

  it('on a picked campaign makes one, linked, however often it is pressed', async () => {
    const { campaigns, own, sql } = site()
    await campaigns.look(who, { link: true })
    const start = (fresh: string) =>
      campaigns.start(who, { siteCampaignId: fresh, picked: 'c1' }, async (id, name) => {
        await own.make({
          siteCampaignId: id,
          name: name ?? 'New',
          gm: { accountId: 'gm', name: '' }
        })
        return `row-${id}`
      })
    const id = await start('new1')
    expect(id).toBe('row-new1')
    expect(await start('new2')).toBe(id)
    expect(await campaigns.link(id, { pick: 'c1' })).toBe('linked')
    expect(await own.read(id)).toMatchObject({ name: 'The Hollow Crown', players: [] })
    expect(await sql.all('select id from campaigns')).toEqual([{ id }])
    expect(
      campaigns.start(who, { siteCampaignId: 'new3', picked: 'c7' }, async one => one)
    ).rejects.toMatchObject({ code: 'notFree' })
  })
})

describe('an account that goes', () => {
  it('hands its campaigns on through Kith, or lets them go', async () => {
    const who = { accountId: 'gm', viewer: GM }
    const { campaigns, own, add, kith } = site()
    const id = await add('g1', 'gm', ['player'])
    expect(await campaigns.link(id)).toBe('linked')
    expect(await campaigns.giveUp(who, [id], async () => ['player'])).toBeNull()
    expect((await own.read(id))?.gm).toBe('player')
    expect(kith.state.changes.at(-1)?.body).toMatchObject({ change: 'hand-over' })

    const alone = site()
    const mine = await alone.add('g1')
    await alone.campaigns.link(mine)
    alone.kith.state.up = false
    const away = await quiet(() => alone.campaigns.giveUp(who, [mine], async () => []))
    expect(away).toMatchObject({ why: 'away', partWay: false })
    alone.kith.state.up = true
    expect(await alone.campaigns.giveUp(who, [mine], async () => [])).toBeNull()
    expect(await alone.campaigns.linkOf(mine)).toBeNull()
  })

  it('is kept while Kith says no to letting a campaign go, but for one that isn’t theirs', async () => {
    const { campaigns, add, kith } = site()
    const id = await add('g1')
    await campaigns.link(id)
    const { fetch } = kith.binding
    let code = 'conflict'
    kith.binding.fetch = async (...args: Parameters<typeof fetch>) => {
      const request = args[0] as Request
      if (!request.url.endsWith('/changes')) return fetch(...args)
      return Response.json(
        { error: { code, message: 'Nothing was deleted.' } },
        { status: code === 'conflict' ? 409 : 403 }
      )
    }
    const letGo = () => campaigns.giveUp({ accountId: 'gm', viewer: GM }, [id], async () => [])
    expect(await letGo()).toMatchObject({ why: 'refused', partWay: false })
    code = 'forbidden'
    expect(await letGo()).toBeNull()
  })

  it('leaves nothing of it or of a deleted campaign behind', async () => {
    const { campaigns, calls, add, sql } = site()
    const id = await add('g1')
    await campaigns.look({ accountId: 'gm', viewer: GM }, { link: true })
    await calls.campaign(copyOf())
    await calls.campaign(copyOf({ number: 11 }))
    await campaigns.cameOff(id, 'player')
    await campaigns.forgetAccount('player')
    // The copy still lists them, so they would be seated as they sign in again.
    expect(await sql.all('select person from kith_players_off')).toEqual([{ person: PLAYER }])
    const row = () => sql.first('select before from kith_campaigns')
    expect(await row()).toEqual({ before: null })
    await campaigns.forgetAccount('gm')
    await campaigns.forget(id)
    for (const table of ['kith_members', 'kith_starts', 'kith_players_off', 'kith_campaigns'])
      expect(await sql.all(`select * from ${table}`)).toEqual([])
  })
})

describe('KithSite.characters', () => {
  it('names who plays whom, and never says nobody for a campaign it can’t find', async () => {
    const { calls, add } = site()
    await add('g1')
    await calls.campaign(copyOf())
    const asked = { kithCampaignId: 'c1', siteCampaignId: 'g1' }
    expect(await calls.characters(asked)).toEqual({
      ok: true,
      characters: [{ person: PLAYER, name: 'Ash', sheetUrl: null }]
    })
    const other = () => calls.characters({ ...asked, siteCampaignId: 'g2' })
    expect(quiet(other)).rejects.toThrow('characters_failed')
  })
})

describe('the nightly check', () => {
  it('finds nothing amiss, then puts right what is', async () => {
    const { campaigns, own, add, sql } = site()
    const id = await add('g1', 'gm', ['player'])
    await campaigns.link(id)
    expect(await campaigns.check()).toBe(0)
    await sql.run("update campaigns set name = 'Wrong'")
    expect(await quiet(() => campaigns.check())).toBe(1)
    expect((await own.read(id))?.name).toBe('Mine')
  })
})
