// Starting a campaign on a site needs Kith, where campaigns are kept (see ./index.ts): whoever
// starts one links their account first, once, and none starts while Kith isn't answering. They may
// pick a campaign they run there already. Kith notes a pick under the new campaign's id before
// anything is made here, so one it won't take leaves nothing to undo.
import type { TablesToLink } from '@kithtown/client'
import type { Sql } from '../d1/sql'
import { kithKnows } from './accounts'
import { ProvisionRefusal } from './refusal'
import { type CampaignSite, cutName } from './site'
import { KithStartRefusal, kithPicks, pickOnKith } from './start'

/** Whoever starts a campaign: their account, and what Kith is asked as ({@link KITH_PERSON}). */
export interface Starter {
  readonly accountId: string
  readonly viewer: string
}

type KithPick = TablesToLink['campaigns'][number]

/** What a site's page draws before somebody starts a campaign. */
export interface KithStart {
  /** They linked their account already. */
  readonly linked: boolean
  /** Kith isn't answering: nothing can start. */
  readonly away: boolean
  /** The campaigns they run there that no game site has. */
  readonly tables: readonly KithPick[]
}

/** How long a pick that made nothing is offered from here, and one that made a campaign answers it. */
const OFFERED_MS = 2 * 60 * 60_000
/** How long a campaign may take to be made once its id is chosen. */
const MAKING_MS = 2 * 60_000

/** Whether a campaign is being made just now under that id: Kith asks again. */
export const beingMade = async (
  sql: Sql,
  siteCampaignId: string,
  now: number = Date.now()
): Promise<boolean> =>
  (await sql.first(
    `select 1 as making from kith_starts
     where site_campaign_id = ? and made_at is null and picked_at > ?`,
    siteCampaignId,
    now - MAKING_MS
  )) !== null

/** The id to make a campaign under for Kith's `campaignId`: `fresh`, or an earlier try's that made none. */
export async function chosenFor(
  sql: Sql,
  accountId: string,
  { campaignId, name }: KithPick,
  fresh: string,
  now: number
): Promise<string> {
  // Made, so this is a new one: that id is taken.
  await sql.run('delete from kith_starts where account_id = ? and made_at is not null', accountId)
  const row = await sql.first<{ id: string }>(
    `insert into kith_starts (account_id, kith_campaign_id, site_campaign_id, name, picked_at)
     values (?, ?, ?, ?, ?)
     on conflict (account_id, kith_campaign_id) do update set picked_at = excluded.picked_at
     returning site_campaign_id as id`,
    accountId,
    campaignId,
    fresh,
    name,
    now
  )
  return row?.id ?? fresh
}

/** The campaign chosen under that id is here. */
export const nowMade = (
  sql: Sql,
  accountId: string,
  siteCampaignId: string,
  now: number
): Promise<void> =>
  sql.run(
    'update kith_starts set made_at = ? where account_id = ? and site_campaign_id = ?',
    now,
    accountId,
    siteCampaignId
  )

const isLinked = async (sql: Sql, accountId: string): Promise<boolean> =>
  (await sql.first('select 1 as linked from kith_members where account_id = ?', accountId)) !== null

/** The campaigns they could pick. Throws `away`, or `unknown` for whoever has no open account there. */
async function picksOf(
  { sql, kith }: Pick<CampaignSite, 'sql' | 'kith'>,
  who: Starter,
  now: number
): Promise<readonly KithPick[]> {
  if (kith === undefined) return []
  if (!(await kithKnows(sql, who.viewer))) throw new KithStartRefusal('unknown')
  // Kith leaves out one it noted for a campaign that then wasn't made, until its hourly look.
  const held = () =>
    sql.all<KithPick>(
      `select kith_campaign_id as "campaignId", name from kith_starts
       where account_id = ? and picked_at > ? and made_at is null order by picked_at desc`,
      who.accountId,
      now - OFFERED_MS
    )
  return kithPicks(kith, who.viewer, held)
}

/**
 * Whether they may start a campaign, and what they could link it to. `link`: they said yes to
 * keeping campaigns on Kith, kept unless Kith is away. Throws `unknown`.
 */
export async function lookToStart(
  site: Pick<CampaignSite, 'sql' | 'kith'>,
  who: Starter,
  { link = false, now = Date.now() }: { link?: boolean; now?: number } = {}
): Promise<KithStart> {
  const { sql, kith } = site
  if (kith === undefined) return { linked: true, away: false, tables: [] }
  const tables = await picksOf(site, who, now).catch(error => {
    if (error instanceof KithStartRefusal && error.code === 'away') return null
    throw error
  })
  if (link && tables !== null)
    await sql.run(
      'insert into kith_members (account_id, linked_at) values (?, ?) on conflict do nothing',
      who.accountId,
      now
    )
  return { linked: await isLinked(sql, who.accountId), away: tables === null, tables: tables ?? [] }
}

/** Refuses ({@link KithStartRefusal}) unless they linked their account and Kith is answering. */
export async function mayStart(
  site: Pick<CampaignSite, 'sql' | 'kith'>,
  who: Starter,
  now: number = Date.now()
): Promise<readonly KithPick[]> {
  if (site.kith === undefined) return []
  if (!(await isLinked(site.sql, who.accountId))) throw new KithStartRefusal('notLinked')
  return picksOf(site, who, now)
}

/**
 * Start a campaign, once they may: `make` makes it, under the id it is given, and leaves one there
 * already as it is. `siteCampaignId` is a new id, the same one when the same press is tried again.
 * `picked` is the Kith campaign they picked for it: tried again after an answer that got lost, the
 * one made for it is answered. Throws a {@link KithStartRefusal}, or a {@link ProvisionRefusal}
 * with the site's own words when they can have no more. Link it next, with the same pick.
 */
export async function startCampaign<T>(
  site: Pick<CampaignSite, 'sql' | 'kith' | 'read' | 'find' | 'full' | 'nameMax'>,
  who: Starter,
  { siteCampaignId, picked }: { siteCampaignId: string; picked?: string | undefined },
  make: (siteCampaignId: string, name: string | null) => Promise<T>,
  now: number = Date.now()
): Promise<T> {
  const { sql, kith } = site
  const { accountId, viewer } = who
  const before = async () => {
    const id = picked === undefined ? siteCampaignId : await madeFor(sql, accountId, picked, now)
    const key = id === null ? null : await site.find(id, [accountId])
    // Theirs: ids are made on people's own devices, and somebody else may have that one.
    return key !== null && (await site.read(key))?.gm === accountId ? id : null
  }
  const made = await before()
  if (made !== null) return make(made, null)
  const tables = await mayStart(site, who, now)
  // Pressed twice, the first may have made it while Kith was asked.
  const since = await before()
  if (since !== null) return make(since, null)
  const full = (await site.full?.(accountId)) ?? null
  if (full !== null) throw new ProvisionRefusal(full)
  if (picked === undefined) return make(siteCampaignId, null)
  const table = tables.find(one => one.campaignId === picked)
  if (kith === undefined || table === undefined) throw new KithStartRefusal('notFree')
  const id = await chosenFor(sql, accountId, table, siteCampaignId, now)
  try {
    await pickOnKith(kith, viewer, { siteCampaignId: id, name: table.name, campaignId: picked })
  } catch (error) {
    if (error instanceof KithStartRefusal && error.code === 'notFree')
      await sql.run(
        'delete from kith_starts where account_id = ? and site_campaign_id = ?',
        accountId,
        id
      )
    throw error
  }
  const answer = await make(id, cutName(table.name, site.nameMax))
  await nowMade(sql, accountId, id, now)
  return answer
}

/** The id of the campaign an earlier press made for that pick, if its answer may have got lost. */
async function madeFor(
  sql: Sql,
  accountId: string,
  picked: string,
  now: number
): Promise<string | null> {
  const row = await sql.first<{ id: string }>(
    `select site_campaign_id as id from kith_starts
     where account_id = ? and kith_campaign_id = ? and picked_at > ?`,
    accountId,
    picked,
    now - OFFERED_MS
  )
  return row?.id ?? null
}
