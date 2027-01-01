// The one way a campaign of Kith's comes into a site's (see ./index.ts). A copy with a higher
// number than the one held replaces it, any other is let go, so copies may come twice or out of
// order. It is stored first and then settled into the site's campaign. Cut off part way, the same
// steps are done again when Kith sends it again, which it does until this answers with the number.
import type { CampaignCopy, CampaignPerson, CopyAnswer } from '@kithtown/client'
import { reportError } from '../errors/server'
import { accountForKith, accountsOfEach, accountsOfKith } from './accounts'
import { isAway, keepShown } from './away'
import { keepChannel } from './channel'
import { campaignCopyOf } from './copy'
import { kithNames } from './names'
import {
  type CampaignSite,
  type CampaignToKeep,
  cutName,
  type HeldCopy,
  heldIn,
  heldOf,
  type KithRow,
  linkedTo,
  marks,
  namedAccounts,
  rowOf,
  type SiteCampaign,
  type SitePerson,
  SOMEONE
} from './site'
import { beingMade } from './starting'
import { unpressedIn } from './stop-store'

/** How many newer copies may land while one is settled before Kith is left to send again. */
const MAX_ROUNDS = 5

const NEWEST =
  'exists (select 1 from kith_campaigns where id = ? and number = ? and link is not null)'

/** The site's campaign a copy is of: linked to that Kith campaign, or its GM's and to none. */
async function campaignOf(site: CampaignSite, copy: CampaignCopy): Promise<string | null> {
  const { sql } = site
  for (const id of await linkedTo(sql, copy.campaignId))
    if ((await site.read(id))?.siteCampaignId === copy.siteCampaignId) return id
  const gms = await accountsOfKith(sql, copy.gm, site.naming)
  const id = await site.find(copy.siteCampaignId, gms)
  const now = id === null ? null : await site.read(id)
  if (id === null || now === null) {
    if (await beingMade(sql, copy.siteCampaignId))
      throw new Error('that campaign is being made just now: send it again')
    return null
  }
  const row = await rowOf(sql, id)
  // Linked to it since the first read: Kith sends a new link's copy as it answers the site's ask.
  if (row?.kith_campaign_id === copy.campaignId) return id
  if (row !== null && (row.kith_campaign_id ?? row.taken_off) !== null) return null
  if (row?.let_go === copy.link) return null
  return now.gm !== null && gms.includes(now.gm) ? id : null
}

/**
 * `KithSite.campaign`, and what Kith answers a change with: keep the copy if it is newer than the
 * one here, and answer the number the site then has. `gone`: there is no such campaign here any
 * more, and Kith unlinks it. `after`, as {@link settleCopy} has it.
 */
export async function takeCopy(
  site: CampaignSite,
  raw: unknown,
  now: number = Date.now(),
  after?: After
): Promise<CopyAnswer> {
  const { sql } = site
  const copy = campaignCopyOf(raw)
  if (copy === null) throw new Error('not a copy of a campaign')
  const id = await campaignOf(site, copy)
  if (id === null) return { gone: true }
  const taken = await sql.first<KithRow>(
    `insert into kith_campaigns (id, kith_campaign_id, linked_at, link, number, copy, taken_at)
     values (?1, ?2, ?3, ?4, ?5, ?6, ?3)
     on conflict (id) do update set
       linked_at = iif(kith_campaigns.kith_campaign_id is excluded.kith_campaign_id,
         kith_campaigns.linked_at, excluded.linked_at),
       kith_campaign_id = excluded.kith_campaign_id, asked_id = null, let_alone = 0, let_go = null,
       before = iif(kith_campaigns.settled >= kith_campaigns.number, kith_campaigns.copy,
         kith_campaigns.before),
       link = excluded.link, number = excluded.number, copy = excluded.copy,
       taken_at = excluded.taken_at
     where excluded.number > kith_campaigns.number and kith_campaigns.taken_off is null
     returning *`,
    id,
    copy.campaignId,
    now,
    copy.link,
    copy.number,
    JSON.stringify(copy)
  )
  if (taken === null) {
    const held = await heldOf(sql, id)
    if (held && held.settled >= held.number) return { number: held.number }
  }
  const settled = await settleCopy(site, id, now, { newest: taken, after })
  return settled === null ? { gone: true } : { number: settled.number }
}

/**
 * Write the newest copy of campaign `id` into it, again if a newer one lands meanwhile. Done
 * twice, the second changes nothing: what it `changed` was amiss. Null when it has no copy, or is
 * gone. `newest` is its row, if just read. With `after`, it answers once who is in the campaign is
 * written, and the rest is finished there: only for a copy Kith sends again until it is answered.
 */
export async function settleCopy(
  site: CampaignSite,
  id: string,
  now: number = Date.now(),
  { newest = null, after }: { newest?: KithRow | null; after?: After | undefined } = {}
): Promise<{ number: number; changed: string[] } | null> {
  let row = newest
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const held = row === null ? await heldOf(site.sql, id) : heldIn(row)
    row = null
    if (held === null) return null
    const written = await write(site, id, held, now)
    if (written === null) return null
    const { changed, waiting } = written
    const { number } = held
    const finish = async (): Promise<boolean> => {
      await Promise.all([
        // Best effort, so it never fails the other.
        keepChannel(site, id, held.copy.channel, now),
        keepShown(site, held.copy.campaignId, held.copy.shown, now)
      ])
      const done = await site.sql.first(
        `update kith_campaigns set settled = number, waiting = ?
         where id = ? and number = ? and link is not null returning number`,
        JSON.stringify(waiting),
        id,
        number
      )
      return done !== null
    }
    if (after !== undefined) {
      // Who waits for an account shows with who is in it: whoever asked for this may have changed it.
      if (JSON.stringify(waiting) !== JSON.stringify(held.waiting))
        await site.sql.run(
          'update kith_campaigns set waiting = ? where id = ? and number = ? and link is not null',
          JSON.stringify(waiting),
          id,
          number
        )
      const rest = async () => {
        if (!(await finish())) await settleCopy(site, id, now)
      }
      after(rest().catch(error => reportError(error, { where: 'kith.settle', id })))
      return { number, changed }
    }
    if (await finish()) return { number, changed }
  }
  throw new Error('newer copies kept arriving: send it again')
}

/** A request's `waitUntil`: work that outlives its answer. */
type After = (work: Promise<unknown>) => void

interface Written {
  readonly changed: string[]
  /** Its players with no account here. */
  readonly waiting: CampaignPerson[]
}

/** Who is in the campaign, who runs it, its name and its invite, as the copy has them. */
async function write(
  site: CampaignSite,
  id: string,
  held: HeldCopy,
  now: number
): Promise<Written | null> {
  const { copy } = held
  const fresh = async () => {
    await site.refresh?.(id)
    return site.read(id)
  }
  const [before, accounts] = await Promise.all([
    fresh(),
    accountsOfEach(site.sql, [copy.gm, ...copy.players], site.naming)
  ])
  if (before === null) return null
  const { campaign, back, ...written } = await asCopied(site, id, before, held, accounts, now)
  const [moved] = await Promise.all([
    site.keep(id, campaign),
    unpressedIn(
      site.stops,
      id,
      campaign.goes.map(({ accountId }) => accountId)
    ),
    // Back on Kith's word: a leaving or removal here no longer holds.
    back.length > 0 &&
      site.sql.run(
        'delete from kith_players_off where id = ? and person in (select value from json_each(?))',
        id,
        JSON.stringify(back)
      )
  ])
  if (moved && written.changed.length === 0) written.changed.push('campaign')
  if (copy.invite !== null && copy.invite !== held.invite) {
    if (held.invite !== null) await site.newInvite(id)
    await site.sql.run(
      'update kith_campaigns set invite = ? where id = ? and number = ?',
      copy.invite,
      id,
      held.number
    )
  }
  return written
}

/**
 * The campaign the copy asks for: its GM, a place for each player with an account here, however
 * many they have, and none for anybody else. Somebody with no account here is only `waiting`: none
 * is made for them, and their place comes with their first sign-in ({@link comeIn}). Somebody Kith
 * has no name for can't be on a copy, so they stay.
 */
async function asCopied(
  site: CampaignSite,
  id: string,
  before: SiteCampaign,
  { copy, number }: HeldCopy,
  /** The accounts here of its GM, then of each player ({@link accountsOfEach}). */
  [gms = [], ...theirs]: readonly (readonly string[])[],
  now: number
): Promise<Written & { campaign: CampaignToKeep; back: readonly string[] }> {
  const { sql, naming } = site
  const here = new Set([...(before.gm === null ? [] : [before.gm]), ...before.players])
  // The one that runs it already, else one they play with here, else where their sign-in lands.
  const gm =
    gms.find(one => one === before.gm) ??
    gms.find(one => here.has(one)) ??
    gms[0] ??
    (await accountForKith(sql, copy.gm, naming, now)).accountId

  const waiting: CampaignPerson[] = []
  const wanted = new Set<string>()
  for (const [n, player] of copy.players.entries()) {
    const accounts = theirs[n] ?? []
    if (accounts.includes(gm)) continue
    const sits = accounts.find(one => here.has(one))
    // One that has ended keeps its roster on Kith, so whoever came off here since stays off.
    if (copy.state === 'ended' && sits === undefined && (await cameOff(site, id, player))) continue
    const account = sits ?? accounts[0]
    if (account === undefined) waiting.push(player)
    else wanted.add(account)
  }

  const known = await namedAccounts(site, [...here, ...wanted, gm])
  const goes: { accountId: string; removed: boolean }[] = []
  for (const accountId of here) {
    if (accountId === gm || wanted.has(accountId)) continue
    const person = known.get(accountId)?.person ?? null
    if (person === null) wanted.add(accountId)
    else goes.push({ accountId, removed: await isOff(site, id, [person]) })
  }
  const called = (accountId: string): SitePerson => ({
    accountId,
    name: known.get(accountId)?.name ?? SOMEONE
  })
  // Whoever is here already, in the order they came, then the rest as Kith lists them.
  const players = [
    ...before.players.filter(one => wanted.has(one)),
    ...[...wanted].filter(one => !before.players.includes(one))
  ].map(called)
  const joins = [gm, ...wanted].filter(one => !here.has(one)).map(called)
  const name = cutName(copy.name, site.nameMax)
  return {
    campaign: {
      siteCampaignId: before.siteCampaignId,
      number,
      name,
      gm: { accountId: gm, name: known.get(gm)?.name ?? (copy.gm.name.trim() || SOMEONE) },
      players,
      joins,
      goes,
      shown: copy.shown,
      newest: { sql: NEWEST, values: [id, number] }
    },
    waiting,
    back: joins.flatMap(one => known.get(one.accountId)?.person ?? []),
    changed: [
      ...(before.gm === gm ? [] : ['gm']),
      ...(goes.length > 0 || joins.some(one => one.accountId !== gm) ? ['players'] : []),
      ...(before.name === name ? [] : ['name'])
    ]
  }
}

const isOff = async (
  { sql }: Pick<CampaignSite, 'sql'>,
  id: string,
  people: readonly string[]
): Promise<boolean> =>
  people.length > 0 &&
  (await sql.first(
    `select 1 as off from kith_players_off where id = ? and person in (${marks(people.length)})`,
    id,
    ...people
  )) !== null

/** Whether they came off the campaign here, by any name Kith has for them. */
const cameOff = (site: CampaignSite, id: string, player: CampaignPerson): Promise<boolean> =>
  isOff(site, id, kithNames(player))

/** Note that `person` came off campaign `id` here at `at`, or with null that they are back. */
export async function noteOff(
  { sql }: Pick<CampaignSite, 'sql'>,
  id: string,
  person: string,
  at: number | null
): Promise<void> {
  if (at === null)
    await sql.run('delete from kith_players_off where id = ? and person = ?', id, person)
  else
    await sql.run(
      `insert into kith_players_off (id, person, off_at) values (?, ?, ?)
       on conflict (id, person) do update set off_at = excluded.off_at`,
      id,
      person,
      at
    )
}

/**
 * Account `accountId` signed in, whom a copy may list as `waiting` since they had none here: in
 * those campaigns now. Whether there were any. Never throws.
 */
export async function comeIn(site: CampaignSite, accountId: string): Promise<boolean> {
  const where = 'kith.come-in'
  try {
    const found = await site.sql.all<{ id: string }>(
      `select distinct k.id from kith_campaigns k, json_each(k.waiting) w, accounts a
       where a.account_id = ?1 and k.waiting <> '[]' and k.link is not null
         and (a.discord_id in (json_extract(w.value, '$.discordId'),
             json_extract(w.value, '$.attachedDiscord'))
           or a.central_id = ?2 || json_extract(w.value, '$.accountId'))`,
      accountId,
      `${site.naming.trusts ?? 'kith'}:`
    )
    // Each by itself: one that can't be settled just now keeps nobody out of the others.
    await Promise.all(
      found.map(({ id }) => settleCopy(site, id).catch(error => reportError(error, { where, id })))
    )
    return found.length > 0
  } catch (error) {
    reportError(error, { where })
    return false
  }
}

/**
 * Kith no longer has campaign `id` linked: it is the site's own from now, as it stands. It is not
 * asked for again from here, and a copy sent before that comes late links nothing. `again`: it may
 * be, as with a new GM.
 */
export async function letGo(
  site: CampaignSite,
  id: string,
  { again = false }: { again?: boolean } = {}
): Promise<void> {
  const { sql } = site
  const row = await rowOf(sql, id)
  if (row === null || row.kith_campaign_id === null) return
  // Hidden with its campaign, it shows again: nothing would say so any more.
  if (await isAway(sql, id)) await keepShown(site, row.kith_campaign_id, true, Date.now())
  await keepChannel(site, id, null, Date.now())
  await sql.run(
    `update kith_campaigns set let_go = coalesce(link, let_go), link = null, waiting = '[]',
       kith_campaign_id = null, linked_at = null, asked_id = null, let_alone = ?
     where id = ? and kith_campaign_id = ?`,
    again ? 0 : 1,
    id,
    row.kith_campaign_id
  )
  await site.letGo?.(id)
}
