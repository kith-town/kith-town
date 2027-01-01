// What a game site supplies of its own for its campaigns to be kept on Kith (see ./index.ts), and
// how the kit names the site's people to Kith.
import type { CampaignCopy, CampaignPerson, KithBinding } from '@kithtown/client'
import type { Sql, SqlValue } from '../d1/sql'
import type { SiteNaming } from './accounts'
import { isKithPerson } from './names'
import type { CampaignWords } from './refusal'
import type { StopState } from './stop'

/** A site's campaign as it is there now. */
export interface SiteCampaign {
  /** What Kith knows it by: the id in its address. */
  readonly siteCampaignId: string
  readonly name: string
  /** The account that runs it. */
  readonly gm: string | null
  /** The accounts that play in it, the longest there first; its GM is not one. */
  readonly players: readonly string[]
}

/** Whoever asks: somebody signed in here, as sign-in's `Identity` has them. */
export interface KithCaller {
  readonly accountId: string
  /** What Kith is asked as: their Discord id, or `account:<id>`. */
  readonly discordId: string
  readonly name?: string | null | undefined
}

/** Somebody's account on the site, and what they are called. */
export interface SitePerson {
  readonly accountId: string
  readonly name: string
}

/** A campaign as Kith's copy has it, for the site to write into its own ({@link CampaignSite.keep}). */
export interface CampaignToKeep {
  readonly siteCampaignId: string
  /** The copy's number: a room lets go of one lower than it has. */
  readonly number: number
  readonly name: string
  /** Who runs it from now, whoever did before. */
  readonly gm: SitePerson
  /** Everybody who plays in it from now. */
  readonly players: readonly SitePerson[]
  /** Those of them, and the GM, who were not in it. */
  readonly joins: readonly SitePerson[]
  /** Who is in it no more. `removed`: they were taken off or left here, rather than on Kith. */
  readonly goes: readonly { readonly accountId: string; readonly removed: boolean }[]
  /** Whether it is on show, or hidden with its Kith campaign. */
  readonly shown: boolean
  /** SQL true while this is the newest copy, and its values: a site puts it in each write's `where`. */
  readonly newest: { readonly sql: string; readonly values: readonly SqlValue[] }
}

/**
 * Where a site keeps which Discord channels its campaigns have. Campaigns may share a channel, on
 * every site, so it is kept by channel and campaign, never by channel alone.
 */
export interface SiteChannels {
  /** Whether campaign `id` has it already, from Kith or bound by hand. */
  has(id: string, channelId: string): Promise<boolean>
  /** The channel campaign `id` has from Kith, not the one its GM bound by hand. */
  ofKith(id: string): Promise<string | null>
  /** Bind it to `id` as Kith's, beside any other campaign that has it. False where it can't be just now. */
  bind(id: string, channel: NonNullable<CampaignCopy['channel']>): Promise<boolean>
  /** Let go of Kith's channel for `id` alone; one bound by hand stays. */
  unbind(id: string, channelId: string): Promise<void>
}

/** A press of the stop sign that is up on Kith, by the accounts here of whoever it names. */
export interface StopHeard {
  /** When this was so: an older word than the last one heard is let go. */
  readonly rev: number
  readonly up: readonly {
    readonly id: string
    /** Who pressed it; none for somebody with no account here. */
    readonly accounts: readonly string[]
    /** Their name, for `gms` alone. */
    readonly name: string
    /** Who is told the name; none, and nobody is. */
    readonly gms: readonly string[]
  }[]
}

/**
 * The stop sign on a site with live rooms, which keep it (`StopState`) and show it on every open
 * screen. `hear`: Kith's word on it, shown as it is there; answers what was taken down here that
 * Kith still has up (`hearKithStop`'s `lifted`).
 */
export interface StopRooms {
  hear(id: string, told: StopHeard): Promise<readonly string[]>
}

/** The stop sign on a site without them, which its pages ask for: `stopsInD1`. */
export interface StopStore {
  read(id: string): Promise<StopState>
  /** Change it, `to` asked again should another change land first. */
  change<Told extends { readonly state: StopState }>(
    id: string,
    to: (state: StopState) => Told
  ): Promise<Told>
  /** Its campaign is deleted. */
  drop(id: string): Promise<void>
}

/** The site's own invites, for a campaign Kith doesn't keep. */
export interface SiteInvites {
  /** The campaign a code is to, or null. */
  of(code: string): Promise<string | null>
  /** Its code. */
  code(id: string, by: KithCaller): Promise<string>
  /** A new one, the old one ended with it. */
  renew(id: string, by: KithCaller): Promise<string>
  /**
   * They came by `code`, its own, or null for Kith's: in the campaign, whether or not they were.
   * Throws `full` for no room.
   */
  seat(id: string, who: KithCaller, code: string | null): Promise<void>
}

/**
 * A game site's own half of keeping its campaigns on Kith, for `kithCampaigns`: its campaigns,
 * its rooms and its channels. The kit does the rest, over `KITH_CAMPAIGNS_SQL`'s tables.
 * `id` is the site's own key for a campaign, which may be its `siteCampaignId`.
 */
export interface CampaignSite {
  /** The database with sign-in's tables and `KITH_CAMPAIGNS_SQL`'s. */
  readonly sql: Sql
  /** How it names people: its sign-in's `handOff`. */
  readonly naming: SiteNaming
  /** Kith's gateway (`env.KITH`); unbound, its campaigns are its own. */
  readonly kith: KithBinding | undefined
  /** The most players a campaign takes, or null for any number. */
  readonly takes: number | null
  /** The longest name a campaign has. */
  readonly nameMax: number
  /** A new campaign's id, as its address has it. Default a UUID. */
  newId?(): string
  /**
   * The request's `waitUntil`, where there is one: a change somebody here asked Kith for answers
   * them once the campaign has it, and its channel, and whether it shows, are written after.
   */
  waitUntil?(work: Promise<unknown>): void
  /** A campaign's page. */
  url(siteCampaignId: string): string
  /** What the game calls whoever runs a campaign. Defaults to "GM". */
  readonly runner?: string | undefined
  /** What it says in its own words, where the kit's don't fit. */
  readonly words?: CampaignWords | undefined
  /** A campaign may be started with no name, and is linked once it has one. */
  readonly unnamed?: boolean | undefined

  /** Campaign `id` as it is now, or null when there is none, or it was deleted. */
  read(id: string): Promise<SiteCampaign | null>
  /** The key of the campaign with that address, one that `gms` run before anybody else's. Null for none. */
  find(siteCampaignId: string, gms: readonly string[]): Promise<string | null>
  /** Why account `accountId` can have no more campaigns, in words for them, or null. */
  full?(accountId: string): Promise<string | null>
  /**
   * Make a campaign for `gm` under `siteCampaignId`, and answer its key; one there already is left
   * as it is. Null when it was made before and deleted since: it is made again under another id.
   */
  make(campaign: {
    readonly siteCampaignId: string
    readonly name: string
    readonly gm: SitePerson
  }): Promise<string | null>

  /**
   * Its GM hands a campaign Kith doesn't keep to `to`, one of its players, and plays in it from
   * now. One Kith keeps is handed over there, and here by its copy ({@link keep}).
   */
  handOver(id: string, to: SitePerson): Promise<void>
  /** Its GM renames a campaign Kith doesn't keep. */
  rename(id: string, name: string, by: KithCaller): Promise<void>
  /**
   * An account comes off a campaign here: left, or taken off by its GM, where Kith doesn't keep it
   * or has it ended. Nothing where they aren't in it.
   */
  unseat(id: string, accountId: string, by: KithCaller): Promise<void>
  /** Delete it, and what the site keeps of it: Kith has let it go. Done twice the same as once. */
  end(id: string, by: KithCaller): Promise<void>
  /** Its own invites; without them, nobody joins a campaign Kith doesn't keep. */
  readonly invites?: SiteInvites | undefined
  /** Its first name may still be being typed: it is not linked as its GM looks. */
  stillNaming?(id: string): Promise<boolean>
  /** Where the stop sign is kept, so that whoever is on a campaign's page sees it. */
  readonly stops: StopRooms | StopStore

  /** Before a copy is written: the site's rows are brought up to its room, where a room leads. */
  refresh?(id: string): Promise<void>
  /** Write the campaign as Kith has it, done twice the same as once. True when any of it was not so. */
  keep(id: string, campaign: CampaignToKeep): Promise<boolean>
  /** Kith made a new invite: the site's own old code ends with the one it replaced. */
  newInvite(id: string): Promise<void>
  /** It is hidden with its Kith campaign: close it, and hand its players what is theirs. */
  hide(id: string): Promise<void>
  /** It is about to show again: what `hide` handed back comes back. */
  show?(id: string): Promise<void>
  /** It shows again. */
  shown?(id: string): Promise<void>
  /** Kith let it go: it is the site's own from now. */
  letGo?(id: string): Promise<void>

  /** Who plays which character in it. Throws when it can't say; never an empty list for that. */
  characters(id: string): Promise<
    readonly {
      readonly accountId: string
      readonly name: string
      readonly sheetUrl: string | null
    }[]
  >
  /** Its Discord channels, on a site with a bot. */
  readonly channels?: SiteChannels | undefined
}

/** `?, ?, …` for `n` values. */
export const marks = (n: number): string => Array.from({ length: n }, () => '?').join(', ')

/** A name cut to `max`, no character in two. */
export const cutName = (name: string, max: number): string =>
  name
    .trim()
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()

export const SOMEONE = 'Someone'

/** An account as Kith names it (null for one Kith can't: made ahead, or not tied), and its name. */
export interface NamedAccount {
  readonly person: string | null
  readonly name: string | null
}

/** Accounts here as Kith names them: a Discord id, or without one `account:<their Kith account>`. */
export async function namedAccounts(
  { sql, naming }: Pick<CampaignSite, 'sql' | 'naming'>,
  accountIds: readonly string[]
): Promise<Map<string, NamedAccount>> {
  const tie = `${naming.trusts ?? 'kith'}:`
  const rows = await sql.all<{
    account_id: string
    discord_id: string | null
    central_id: string | null
    name: string | null
  }>(
    `select account_id, discord_id, central_id, name from accounts
     where account_id in (select value from json_each(?))`,
    JSON.stringify(accountIds)
  )
  return new Map(
    rows.map(row => {
      const tied = row.central_id?.startsWith(tie) ? row.central_id.slice(tie.length) : null
      const person = row.discord_id ?? (tied === null ? null : `account:${tied}`)
      return [
        row.account_id,
        { person: isKithPerson(person) ? person : null, name: row.name?.trim() || null }
      ]
    })
  )
}

/** One account as {@link namedAccounts} has it. */
export const namedAccount = async (
  site: Pick<CampaignSite, 'sql' | 'naming'>,
  accountId: string
): Promise<NamedAccount> =>
  (await namedAccounts(site, [accountId])).get(accountId) ?? { person: null, name: null }

/** A campaign's row (`KITH_CAMPAIGNS_SQL`). */
export interface KithRow {
  readonly id: string
  readonly kith_campaign_id: string | null
  readonly asked_id: string | null
  readonly let_alone: number
  readonly taken_off: string | null
  readonly link: string | null
  readonly number: number
  readonly copy: string | null
  readonly settled: number
  readonly invite: string | null
  readonly waiting: string
  readonly let_go: string | null
  readonly channel_id: string | null
  readonly channel_tried: string | null
  readonly channel_tried_at: number | null
}

export const rowOf = (sql: Sql, id: string): Promise<KithRow | null> =>
  sql.first<KithRow>('select * from kith_campaigns where id = ?', id)

/** The campaigns here linked to Kith's `kithCampaignId`: one with its copy first, then the longest linked. */
export async function linkedTo(sql: Sql, kithCampaignId: string): Promise<string[]> {
  const rows = await sql.all<{ id: string }>(
    `select id from kith_campaigns where kith_campaign_id = ?
     order by link is null, linked_at, id`,
    kithCampaignId
  )
  return rows.map(row => row.id)
}

/** The copy campaign `id` has, by the link and number it came with, or null. */
export interface HeldCopy {
  readonly link: string
  readonly number: number
  readonly copy: CampaignCopy
  readonly settled: number
  /** Kith's last invite code written here. */
  readonly invite: string | null
  /** Who is on it with no account here yet. */
  readonly waiting: readonly CampaignPerson[]
}

export const heldOf = async (sql: Sql, id: string): Promise<HeldCopy | null> =>
  heldIn(await rowOf(sql, id))

/** The copy in a campaign's row, or null. */
export function heldIn(row: KithRow | null): HeldCopy | null {
  if (row === null || row.link === null || row.copy === null) return null
  return {
    link: row.link,
    number: row.number,
    copy: JSON.parse(row.copy) as CampaignCopy,
    settled: row.settled,
    invite: row.invite,
    waiting: JSON.parse(row.waiting) as CampaignPerson[]
  }
}
