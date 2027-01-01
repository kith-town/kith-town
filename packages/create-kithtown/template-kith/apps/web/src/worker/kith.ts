/**
 * The site's own half of keeping its campaigns on Kith.town: its campaigns and who plays in them.
 * The kit does the rest, the same on every game site (`kithCampaigns` of `kithtown/kith/worker`):
 * starting one, linking it, taking Kith.town's copies, changing it, hiding it, letting it go.
 */
import {
  type CampaignSite,
  type KithCampaigns,
  kithCampaigns,
  stopsInD1,
  type WaitUntil
} from 'kithtown/kith/worker'
import { d1Sql, type Sql } from 'kithtown/worker/d1'
import { HAND_OFF } from '../lib/kith'
import { SITE_ORIGIN } from '../lib/site'
import type { SiteEnv } from './auth'

/** Where a player downloads or deletes their account here (`src/pages/account.astro`). */
export const ACCOUNT_PAGE: string = `${SITE_ORIGIN}/account/`

/** The most campaigns one account runs. */
const MAX_CAMPAIGNS = 50
const MAX_NAME = 80

type Env = Pick<SiteEnv, 'SHARED' | 'KITH'>

/** The campaigns here, as Kith.town keeps them. `waitUntil`: a request's, for what outlives its page. */
export const kithOf = (env: Env, waitUntil?: WaitUntil): KithCampaigns =>
  kithCampaigns({ ...siteOf(env), ...(waitUntil ? { waitUntil } : {}) })

/** Its players, the longest there first. */
export const playersOf = (sql: Sql, id: string): Promise<{ accountId: string; name: string }[]> =>
  sql.all(
    `select s.account_id as "accountId", coalesce(nullif(trim(a.name), ''), 'Someone') as name
     from seats s join accounts a on a.account_id = s.account_id
     where s.campaign_id = ? order by s.joined_at, s.account_id`,
    id
  )

export function siteOf(env: Env): CampaignSite {
  const sql = d1Sql(env.SHARED)
  const unseat = (id: string, accountId: string) =>
    sql.run('delete from seats where campaign_id = ? and account_id = ?', id, accountId)
  const site: CampaignSite = {
    sql,
    naming: HAND_OFF,
    kith: env.KITH,
    takes: null,
    nameMax: MAX_NAME,
    url: id => `${SITE_ORIGIN}/campaigns/${id}/`,

    async read(id) {
      const row = await sql.first<{ name: string; gm: string | null }>(
        'select name, gm from campaigns where id = ? and deleted_at is null',
        id
      )
      if (row === null) return null
      const players = await playersOf(sql, id)
      return { siteCampaignId: id, ...row, players: players.map(one => one.accountId) }
    },
    async find(id) {
      return (await site.read(id)) === null ? null : id
    },
    async full(accountId) {
      const has = await sql.first<{ n: number }>(
        'select count(*) as n from campaigns where gm = ? and deleted_at is null',
        accountId
      )
      return (has?.n ?? 0) >= MAX_CAMPAIGNS
        ? `An account runs ${MAX_CAMPAIGNS} campaigns at most`
        : null
    },
    async make({ siteCampaignId: id, name, gm }) {
      await sql.run(
        'insert into campaigns (id, name, gm, created_at) values (?, ?, ?, ?) on conflict do nothing',
        id,
        name,
        gm.accountId,
        Date.now()
      )
      return (await site.read(id))?.gm === gm.accountId ? id : null
    },

    // Each write only while this copy is the newest: two may come at once.
    async keep(id, { name, gm, players, joins, goes, newest }) {
      const changed = await sql.first(
        `update campaigns set name = ?, gm = ?
         where id = ? and (name <> ? or gm is not ?) and ${newest.sql} returning id`,
        name,
        gm.accountId,
        id,
        name,
        gm.accountId,
        ...newest.values
      )
      for (const { accountId } of [...goes, gm])
        await sql.run(
          `delete from seats where campaign_id = ? and account_id = ? and ${newest.sql}`,
          id,
          accountId,
          ...newest.values
        )
      for (const { accountId } of players)
        await sql.run(
          `insert into seats (campaign_id, account_id, joined_at)
           select ?, ?, ? where ${newest.sql} on conflict do nothing`,
          id,
          accountId,
          Date.now(),
          ...newest.values
        )
      return changed !== null || joins.length > 0 || goes.length > 0
    },
    async handOver(id, to) {
      const from = (await site.read(id))?.gm
      await sql.run('update campaigns set gm = ? where id = ?', to.accountId, id)
      await unseat(id, to.accountId)
      if (from != null)
        await sql.run(
          `insert into seats (campaign_id, account_id, joined_at) values (?, ?, ?)
           on conflict do nothing`,
          id,
          from,
          Date.now()
        )
    },
    async rename(id, name) {
      await sql.run('update campaigns set name = ? where id = ?', name, id)
    },
    async unseat(id, accountId) {
      await unseat(id, accountId)
    },
    async end(id) {
      await sql.run('delete from seats where campaign_id = ?', id)
      await sql.run(
        `update campaigns set name = '', gm = null, deleted_at = ? where id = ?`,
        Date.now(),
        id
      )
    },

    // The campaign's page asks for it (src/pages/campaigns/campaign.astro). A site with live rooms
    // keeps it in them, and shows it on every open screen: `{ hear }`.
    stops: stopsInD1(sql),

    // The site has no invites of its own, and its pages leave out a hidden campaign (`notAwaySql`).
    // One with a live room closes it in `hide`, and opens it again in `shown`.
    newInvite: async () => {},
    hide: async () => {},

    // Nobody has a character in a campaign yet. Once they do, answer them here, and throw when they
    // can't be read: Kith.town takes an empty answer as nobody having one.
    characters: async () => []
    // `channels` comes with a bot that posts a campaign's news (`SiteChannels`).
  }
  return site
}
