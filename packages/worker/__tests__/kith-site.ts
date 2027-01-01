// A site as small as one can be, for the tests of what keeps its campaigns on Kith.
import type { CampaignCopy, CampaignPerson } from '@kithtown/client'
import { type FakeKith, fakeKith } from '@kithtown/client/testing'
import { HAND_OFF_TIE_SQL, SIGN_IN_SQL, type Sql } from '../src/d1'
import { seedAccounts, testDatabase } from '../src/d1/testing'
import { type CampaignParts, campaignParts } from '../src/kith/campaigns'
import {
  type CampaignSite,
  type CampaignToKeep,
  KITH_CAMPAIGNS_SQL,
  KITH_STOPS_SQL,
  type KithSite,
  type KithSiteProps,
  stopsInD1
} from '../src/kith/index'

export const GM = '100000000000000001'
export const PLAYER = '200000000000000002'
export const OTHER = '300000000000000003'
const KITH: KithSiteProps = { caller: 'kith' }
export const CHANNEL = { guildId: 'g', channelId: 'ch1' }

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

interface SmallSite {
  sql: ReturnType<typeof testDatabase>
  own: CampaignSite
  campaigns: CampaignParts
  kith: FakeKith
  /** What was asked of it beside its rows, in order. */
  did: string[]
  kept: CampaignToKeep[]
  /** Channels the site's bot can't see just now. */
  away: Set<string>
  /** Make one, and answer its key. */
  add(address: string, gm?: string, players?: string[]): Promise<string>
  trips: { made: number }
  calls: KithSite
}

/** A site as small as one can be: campaigns and seats in its database, its key not the address's. */
export function site({
  max = 10,
  ...more
}: {
  max?: number
  waitUntil?: (work: Promise<unknown>) => void
} = {}): SmallSite {
  const sql = testDatabase({
    sql: [
      SIGN_IN_SQL,
      HAND_OFF_TIE_SQL,
      KITH_CAMPAIGNS_SQL,
      KITH_STOPS_SQL,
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
    async rename(id, name) {
      await sql.run('update campaigns set name = ? where id = ?', name, id)
    },
    async unseat(id, accountId) {
      await sql.run('delete from seats where id = ? and account_id = ?', id, accountId)
    },
    async end(id) {
      await sql.run('delete from seats where id = ?', id)
      await sql.run('update campaigns set gone = 1 where id = ?', id)
      did.push(`end ${id}`)
    },
    stops: stopsInD1(sql),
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
  const campaigns = campaignParts(own)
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

export const person = (discordId: string, name = 'Kith name'): CampaignPerson => ({
  person: discordId,
  accountId: `k${discordId.slice(0, 1)}`,
  discordId,
  name,
  avatarUrl: null
})

export const copyOf = (more: Partial<CampaignCopy> = {}): CampaignCopy => ({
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
