/**
 * A game site's side of Kith: the half of linking a site's game to a Kith
 * table that is the same on every site. Each site keeps what is its own: where
 * a link is stored, which channel binding it writes, the words a player reads
 * and its `KithSite` entrypoint class (a `WorkerEntrypoint` Kith's Worker
 * binds). This holds the wire:
 *
 *   - {@link kithSiteAnswer}: a `KithSite` call answered as Kith reads it, from
 *     Kith's binding only (`props.caller` `kith`), a refusal in words and
 *     anything else logged here and kept back;
 *   - {@link KithSite}: the entrypoint's one contract, which Kith's binding
 *     calls and each site's class implements;
 *   - {@link provisionInput}, {@link adoptInput} and {@link seatedOf}: what Kith
 *     sends, checked, since an RPC caller's types are not enforced on the wire;
 *   - {@link shownOf}: what `KithSite.shown` is told, checked;
 *   - {@link forgetKithCharacters}: a deleted account's characters off Kith too;
 *   - {@link kithNamesHere}: Kith's names for somebody, less this site's own
 *     accounts, as sign-in reads them;
 *   - {@link siteGateway}, {@link kithTableOf}, {@link linkKithTable},
 *     {@link answerKithSession}, {@link syncKithSeat} and {@link pressKithStop}:
 *     Kith's gateway as a signed-in player, each refusal a {@link KithRefusal}
 *     with a code the site turns into its own words.
 *
 * Unbound, away or refusing, Kith shows nothing and the site's game plays on.
 */

import type { AgendaEntry, KithBinding, KithClient, ManagedTable } from '@kithtown/client'
import { KithError, kithCampaignId, kithGateway, managedTable } from '@kithtown/client'
import type { SignInTables } from '../auth/store'
import { SIGN_IN_TABLES, signInTables } from '../auth/store'
import type { Sql } from '../d1/sql'

/** Why Kith provisioning or adoption refused: Kith shows the GM the message. */
export class ProvisionRefusal extends Error {
  override name = 'ProvisionRefusal'
}

/** What a `KithSite` call answers Kith: what was made, or why not in words for the GM. */
export type KithSiteAnswer<T extends object> = ({ ok: true } & T) | { ok: false; refusal: string }

/** The props Kith's service binding sets on a site's `KithSite` entrypoint. */
export interface KithSiteProps {
  caller?: string
}

/**
 * One of Kith's calls to a site's `KithSite`, answered. Only a binding whose
 * props say `caller: 'kith'` is served: the prop is a label, so a binding made
 * for something else (a preview, a test) is refused rather than trusted. A
 * {@link ProvisionRefusal} answers `{ ok: false, refusal }`; anything else is
 * logged here and reaches Kith as a bare `<call>_failed`, its text kept back.
 */
export async function kithSiteAnswer<T extends object>(
  props: KithSiteProps | undefined,
  call: string,
  work: () => Promise<T>
): Promise<KithSiteAnswer<T>> {
  // A binding made for something else is a mistake in its set-up, not a GM's refusal.
  if (props?.caller !== 'kith') throw new Error('not_kith')
  try {
    return { ok: true, ...(await work()) }
  } catch (error) {
    if (error instanceof ProvisionRefusal) return { ok: false, refusal: error.message }
    console.error(`Kith.town’s ${call} failed`, error)
    throw new Error(`${call}_failed`)
  }
}

/** A Discord id. */
export const DISCORD_ID: RegExp = /^\d{1,20}$/
/**
 * A person as Kith and its sites both name them: their Discord id, or
 * `account:<Kith account id>` for one who signed up by email or Google (the
 * site's account is tied to it, and sign-in names it the same way there).
 */
export const KITH_PERSON: RegExp = /^(?:\d{1,20}|account:[A-Za-z0-9_-]{1,64})$/
/** Whether `id` names a person Kith knows: see {@link KITH_PERSON}. */
export const isKithPerson = (id: unknown): id is string =>
  typeof id === 'string' && KITH_PERSON.test(id)

/** The most older names Kith sends for one person. */
const ALIASES_MAX = 8

/**
 * The names a call from Kith gives one person, Kith's own first: `discordId`,
 * then its `aliases`, the names a site may know them by from before (the
 * `account:<id>` of an account born by email that has since attached Discord
 * on Kith). Ill-formed ones are dropped; none when `discordId` is ill-formed.
 * For `accountIdOfPerson` and `accountForPerson` (`kithtown/worker/auth`).
 */
export function kithNames(raw: unknown): string[] {
  const input = (raw ?? {}) as { discordId?: unknown; aliases?: unknown }
  if (!isKithPerson(input.discordId)) return []
  const aliases = Array.isArray(input.aliases)
    ? input.aliases.slice(0, ALIASES_MAX).filter(isKithPerson)
    : []
  return [...new Set([input.discordId, ...aliases])]
}
/** A Discord username (lowercase, 2 to 32 of letters, digits, `_` and `.`). */
export const DISCORD_USERNAME: RegExp = /^[a-z0-9_.]{2,32}$/
/** Kith's campaign ids (`@kithtown/client`'s `kithCampaignId`). */
export const KITH_CAMPAIGN_ID: RegExp = /^[A-Za-z0-9_-]{1,64}$/

/** What Kith knows of the GM and the table they made there, for `KithSite.provision`. */
export interface ProvisionInput {
  /** Who they are, as both products name them ({@link KITH_PERSON}): their Discord id, or `account:<id>`. */
  discordId: string
  /** The names a site may know them by from before, after `discordId` ({@link kithNames}). */
  aliases: string[]
  /** Their Discord username, when Kith sent a well-formed one. */
  username?: string
  /** Their name on Discord, as Kith last saw it (blank when none). */
  name: string
  /** Their Discord avatar, or null: anything but a Discord CDN address is dropped. */
  avatarUrl: string | null
  /** The Kith table's campaign id, and its name. */
  kithCampaignId: string
  campaignName: string
}

/** The words for a game in a refusal: `Game` on one site, `campaign` on another. */
export interface ProvisionWords {
  /** As in "A Game needs a name". Default `campaign`. */
  game?: string
  /**
   * Take a person without Discord (`account:<id>`, {@link KITH_PERSON}) too:
   * for a site that finds and makes their account with `accountForPerson`
   * (`kithtown/worker/auth`), never as a Discord id. Unset, only a Discord id.
   */
  withoutDiscord?: boolean
}

/**
 * A Discord avatar, as sign-in keeps one: theirs, under any of their names that
 * is a Discord id (one attached to an account born without it), or Discord's default.
 */
const avatarOf = (names: readonly string[], url: unknown): string | null =>
  typeof url === 'string' &&
  (names.some(
    name => DISCORD_ID.test(name) && url.startsWith(`https://cdn.discordapp.com/avatars/${name}/`)
  ) ||
    url.startsWith('https://cdn.discordapp.com/embed/avatars/'))
    ? url
    : null

/** The person Kith sent, or a refusal: a Discord id, or with `withoutDiscord` anybody Kith names. */
function personOf(raw: unknown, withoutDiscord = false): string {
  if (withoutDiscord) {
    if (!isKithPerson(raw)) throw new ProvisionRefusal('Not a Kith.town account')
  } else if (typeof raw !== 'string' || !DISCORD_ID.test(raw))
    throw new ProvisionRefusal('Not a Discord account')
  return raw
}

/** The Kith campaign id Kith sent, or a refusal. */
function campaignIdOf(raw: unknown): string {
  if (typeof raw !== 'string' || !KITH_CAMPAIGN_ID.test(raw))
    throw new ProvisionRefusal('Not a Kith.town campaign')
  return raw
}

/** `provision`'s input, checked, or a {@link ProvisionRefusal}. */
export function provisionInput(raw: unknown, words: ProvisionWords = {}): ProvisionInput {
  const input = (raw ?? {}) as Record<string, unknown>
  const discordId = personOf(input.discordId, words.withoutDiscord)
  const kithCampaignId = campaignIdOf(input.kithCampaignId)
  const { campaignName, username, name } = input
  if (typeof campaignName !== 'string' || campaignName.trim() === '')
    throw new ProvisionRefusal(`A ${words.game ?? 'campaign'} needs a name`)
  const aliases = words.withoutDiscord ? kithNames(input).slice(1) : []
  return {
    discordId,
    aliases,
    kithCampaignId,
    campaignName,
    ...(typeof username === 'string' && DISCORD_USERNAME.test(username) ? { username } : {}),
    name: typeof name === 'string' ? name : '',
    avatarUrl: avatarOf([discordId, ...aliases], input.avatarUrl)
  }
}

/** A game made on the site alone, and the Kith table Kith has made for it since. */
export interface AdoptInput {
  /** Whoever Kith made the table for: the game's GM. */
  discordId: string
  /** Their older names ({@link kithNames}). */
  aliases: string[]
  /** The game's id on the site. */
  gameId: string
  kithCampaignId: string
}

/**
 * `adopt`'s input, checked, or a {@link ProvisionRefusal}. The site's own id is
 * read from `idKey` (default `gameId`), as its `KithSite` names it.
 */
export function adoptInput(
  raw: unknown,
  words: ProvisionWords & { idKey?: string } = {}
): AdoptInput {
  const input = (raw ?? {}) as Record<string, unknown>
  const discordId = personOf(input.discordId, words.withoutDiscord)
  const kithCampaignId = campaignIdOf(input.kithCampaignId)
  const gameId = input[words.idKey ?? 'gameId']
  if (typeof gameId !== 'string' || gameId === '')
    throw new ProvisionRefusal(`Not a ${words.game ?? 'campaign'}`)
  const aliases = words.withoutDiscord ? kithNames(input).slice(1) : []
  return {
    discordId,
    aliases,
    gameId,
    kithCampaignId
  }
}

/**
 * A player who took a seat at a Kith table, for `KithSite.seat`: the site seats
 * them on its own game linked to that table, as its own invite would.
 */
export interface SeatInput {
  /** The player, as Kith names them ({@link KITH_PERSON}). */
  discordId: string
  /** Their older names ({@link kithNames}): none from a Kith that sends none. */
  aliases?: string[]
  username?: string
  name: string
  avatarUrl: string | null
  kithCampaignId: string
  /** The site game's GM, as `seated` named them and Kith checked they run the Kith table. */
  gm: string
}

/** Somebody Kith names, for `KithSite.account`. */
export interface KithPersonInput {
  discordId: string
  aliases?: string[]
}

/** Somebody Kith names and a Kith table, for `KithSite.seated`. */
export interface SeatedInput extends KithPersonInput {
  kithCampaignId: string
}

/** What `KithSite.seated` answers: whether they play there, and who runs the game there. */
export interface Seated {
  seated: boolean
  gm: string | null
}

/** What `KithSite.account` answers: whether they have an account there, and the page that manages it. */
export interface SiteAccount {
  held: boolean
  url: string
}

/**
 * A Kith campaign hidden with its GM's switched off Kith account, or shown
 * again, for `KithSite.shown`: the site stops showing whatever it has linked to
 * it, or shows it as it was. It erases nothing, and every player's characters
 * stay theirs to play. Told again until the site answers, so taking the same
 * word twice changes nothing.
 */
export interface ShownInput {
  kithCampaignId: string
  shown: boolean
}

/** What Kith sends `KithSite.adopt`: the game as the site names it (`gameId` or `campaignId`). */
export type AdoptCall = KithPersonInput & { kithCampaignId: string } & (
    | { gameId: string }
    | { campaignId: string }
  )

/**
 * A game site's `KithSite` entrypoint: the one contract Kith's service binding
 * calls and every site's entrypoint class implements, so a mismatch on either
 * side is a type error. `Made` is what a site answers for a game it made or
 * found; Kith reads its `url`.
 */
export interface KithSite<Made extends { url: string } = { url: string }> {
  provision(input: ProvisionInput): Promise<KithSiteAnswer<Made>>
  adopt(input: AdoptCall): Promise<KithSiteAnswer<Made>>
  seat(input: SeatInput): Promise<KithSiteAnswer<Made>>
  seated(input: SeatedInput): Promise<Seated>
  account(input: KithPersonInput): Promise<SiteAccount>
  shown(input: ShownInput): Promise<{ ok: true }>
}

/**
 * `seat` and `seated`'s person and table, checked: Kith's names for them
 * ({@link kithNames}) and the Kith table, or null when either is ill-formed.
 */
export function seatedOf(raw: unknown): { names: string[]; kithCampaignId: string } | null {
  const names = kithNames(raw)
  const { kithCampaignId } = (raw ?? {}) as { kithCampaignId?: unknown }
  if (names.length === 0 || typeof kithCampaignId !== 'string') return null
  return KITH_CAMPAIGN_ID.test(kithCampaignId) ? { names, kithCampaignId } : null
}

/** `shown`'s input, checked, or null when it is ill-formed. */
export function shownOf(raw: unknown): ShownInput | null {
  const { kithCampaignId, shown } = (raw ?? {}) as Partial<Record<keyof ShownInput, unknown>>
  if (typeof kithCampaignId !== 'string' || typeof shown !== 'boolean') return null
  return KITH_CAMPAIGN_ID.test(kithCampaignId) ? { kithCampaignId, shown } : null
}

/**
 * Kith's names for somebody, less any `account:<id>` that is this site's own
 * account `<id>` (one with neither Discord nor a tie to Kith): an `account:`
 * name from Kith is Kith's account id, never one of the site's. What a site
 * passes to `accountIdOfPerson` and `accountForPerson` (`kithtown/worker/auth`).
 */
export async function kithNamesHere(
  sql: Sql,
  names: readonly string[],
  tables: SignInTables = SIGN_IN_TABLES
): Promise<string[]> {
  const { accounts } = signInTables(tables)
  const kept: string[] = []
  for (const name of names) {
    if (name.startsWith('account:')) {
      const own = await sql.first<{ own: number }>(
        `select 1 as own from ${accounts} where account_id = ? and discord_id is null and central_id is null`,
        name.slice('account:'.length)
      )
      if (own !== null) continue
    }
    kept.push(name)
  }
  return kept
}

/** How long a call to Kith may take before Kith counts as away. */
export const KITH_TIMEOUT_MS = 8_000

/**
 * Kith's gateway (`KITH`, a service binding) as `viewer` ({@link KITH_PERSON}): a
 * call that outlasts `timeoutMs` fails, so a slow Kith never holds a page.
 */
export function siteGateway(
  kith: KithBinding,
  viewer: string,
  timeoutMs: number = KITH_TIMEOUT_MS
): KithClient {
  return kithGateway(
    {
      fetch: request =>
        new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Kith.town did not answer in time')),
            timeoutMs
          )
          // Read whole inside the deadline, so a body that stalls after its headers fails too.
          kith
            .fetch(request)
            .then(async response => {
              const body = await response.arrayBuffer()
              // A 204 (and the like) may carry no body, not even an empty one.
              return new Response(body.byteLength === 0 ? null : body, response)
            })
            .then(resolve, reject)
            .finally(() => clearTimeout(timer))
        })
    },
    viewer
  )
}

/**
 * Before a site deletes the account of `viewer` ({@link KITH_PERSON}): their
 * characters from the site go from Kith too (`names`: every one they have
 * here, cut as {@link syncKithSeat} cuts them). Throws a {@link KithRefusal} when Kith
 * could not do it, so the site keeps the account and asks the player to try
 * again. A page of theirs still open may put one back (`syncKithSeat`) until the
 * account is gone: ask once more then, best effort. With no binding (a preview), or for somebody Kith cannot name (a test
 * account), Kith holds nothing of theirs.
 */
export async function forgetKithCharacters(
  kith: KithBinding | undefined,
  viewer: string,
  names: readonly string[]
): Promise<void> {
  if (kith === undefined || !isKithPerson(viewer)) return
  const kept = new Set(names.map(seatName).filter(name => name !== ''))
  try {
    await siteGateway(kith, viewer).forgetCharacters([...kept])
  } catch (error) {
    throw passOn(error)
  }
}

/** A Kith table as `client` sees it, or null: Kith away, refusing or saying something odd. */
export function kithTableOf(client: KithClient, campaignId: string): Promise<ManagedTable | null> {
  return managedTable(client, campaignId).catch(() => null)
}

/**
 * Why a Kith call refused, as a code the site words its own way:
 *
 *   - `notALink`: not a Kith table's address;
 *   - `unreachable`: no binding, or Kith away;
 *   - `notFound`: Kith shows the viewer no such table;
 *   - `notYours`: the viewer doesn't run it, so may not link to it;
 *   - `notLinked`: the site's game has no Kith table;
 *   - `notNext`: not the table's next session;
 *   - `kith`: Kith's own refusal (`status` below 500), its words in `message`.
 */
export type KithRefusalCode =
  | 'notALink'
  | 'unreachable'
  | 'notFound'
  | 'notYours'
  | 'notLinked'
  | 'notNext'
  | 'kith'

export class KithRefusal extends Error {
  override name = 'KithRefusal'
  readonly code: KithRefusalCode
  /** Kith's status, for `kith`; otherwise what an HTTP answer would say. */
  readonly status: number

  constructor(code: KithRefusalCode, status: number, message: string = code) {
    super(message)
    this.code = code
    this.status = status
  }
}

/** The status a code answers with over HTTP. */
const STATUS: Record<Exclude<KithRefusalCode, 'kith'>, number> = {
  notALink: 400,
  unreachable: 503,
  notFound: 404,
  notYours: 403,
  notLinked: 404,
  notNext: 409
}

const refuse = (code: Exclude<KithRefusalCode, 'kith'>): KithRefusal =>
  new KithRefusal(code, STATUS[code])

/** Kith's own refusal passed on, or `unreachable` for anything else. */
const passOn = (error: unknown): KithRefusal =>
  error instanceof KithError && error.status < 500
    ? new KithRefusal('kith', error.status, error.message)
    : refuse('unreachable')

/**
 * The Kith table a pasted `link` names, as `viewer` sees it, for the site to
 * link its game to: only one they run. Refuses `notALink`, `unreachable`,
 * `notFound` or `notYours`. The site stores the link and binds its channel.
 * `managedTable` does not tell a table Kith won't show from Kith away, so
 * `notFound` covers both: its words say so ("no such table you can see, or
 * can't be reached just now").
 */
export async function linkKithTable(
  kith: KithBinding | undefined,
  viewer: string,
  link: string
): Promise<ManagedTable> {
  const campaignId = kithCampaignId(link)
  if (campaignId === undefined) throw refuse('notALink')
  if (kith === undefined) throw refuse('unreachable')
  const table = await kithTableOf(siteGateway(kith, viewer), campaignId)
  if (table === null) throw refuse('notFound')
  if (!table.runs) throw refuse('notYours')
  return table
}

export type KithIntent = 'in' | 'maybe' | 'out'

/** The answers a player may give a session. */
export const KITH_INTENTS: ReadonlySet<string> = new Set<KithIntent>(['in', 'maybe', 'out'])

/**
 * The viewer's in, maybe or out for the linked Kith table's next session
 * (`campaignId`, null when the site's game has none); answers the table again.
 * Refuses `notLinked`, `unreachable`, `notNext` or Kith's own `kith`. A
 * table Kith won't read back is `unreachable` either way (`managedTable` does
 * not tell refusing from away): the site's words ask them to try again.
 */
export async function answerKithSession(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null,
  sessionId: string,
  intent: KithIntent
): Promise<ManagedTable> {
  if (campaignId === null) throw refuse('notLinked')
  if (kith === undefined) throw refuse('unreachable')
  const client = siteGateway(kith, viewer)
  const table = await kithTableOf(client, campaignId)
  if (table === null) throw refuse('unreachable')
  if (table.next === null || table.next.sessionId !== sessionId) throw refuse('notNext')
  try {
    await client.rsvp(sessionId, { intent })
  } catch (error) {
    throw passOn(error)
  }
  // Kith has the answer; if it can't be read back, say the table as it was, answered.
  const after = await kithTableOf(client, campaignId)
  return after ?? { ...table, next: answered(table.next, intent) }
}

/** The session as the viewer's answer leaves it: their intent, and the tally moved to match. */
function answered(next: AgendaEntry, intent: KithIntent): AgendaEntry {
  const tally = { ...next.tally }
  const before = next.myIntent
  if (before === intent) return next
  if (before === null) tally.noReply = Math.max(0, tally.noReply - 1)
  else tally[before] = Math.max(0, tally[before] - 1)
  tally[intent] += 1
  return { ...next, myIntent: intent, tally }
}

/** Kith's limit on a character's name (`CHARACTER_LIMITS` in Kith's hub). */
export const KITH_NAME_LIMIT = 80

/** Kith's limit on a sheet link (`CHARACTER_LIMITS` in Kith's hub). */
export const KITH_SHEET_URL_LIMIT = 500

/** A character's name as a seat keeps it: trimmed again once cut, so the two compare equal. */
const seatName = (name: string): string => name.trim().slice(0, KITH_NAME_LIMIT).trim()

/** A sheet link Kith keeps (http or https, within its limit), or null. */
function sheetUrlOf(url: string | null): string | null {
  if (url === null || url.length > KITH_SHEET_URL_LIMIT) return null
  return /^https?:\/\//i.test(url) ? url : null
}

/** A character as a player's seat on Kith shows it. */
export interface KithSeatCharacter {
  name: string
  /** Its sheet's address on the site, or null when it is private. */
  sheetUrl: string | null
}

/**
 * Put the viewer's character on their player's seat at the Kith table, when
 * the seat says otherwise: what Kith holds is the record, so a seat cleared or
 * edited there is put right. Nothing for a GM's seat or a blank name. Answers
 * whether the seat now shows it; Kith refusing or away answers false and
 * changes nothing here.
 */
export async function syncKithSeat(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string,
  character: KithSeatCharacter
): Promise<boolean> {
  const name = seatName(character.name)
  const sheetUrl = sheetUrlOf(character.sheetUrl)
  if (kith === undefined || name === '') return false
  try {
    const client = siteGateway(kith, viewer)
    const { roster } = await client.roster(campaignId)
    const seat = roster.find(s => s.mine && s.role === 'player')
    if (seat === undefined) return false
    if (seat.character === name && seat.sheetUrl === sheetUrl) return true
    await client.character(campaignId, {
      name,
      sheetUrl
    })
    return true
  } catch (error) {
    console.warn('[kith] putting a character on its Kith seat failed', error)
    return false
  }
}

/**
 * The stop sign, pressed for the linked Kith table: Kith runs it for every
 * site. Refuses `notLinked`, `unreachable` or Kith's own `kith`.
 */
export async function pressKithStop(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null
): Promise<Awaited<ReturnType<KithClient['stop']>>> {
  if (campaignId === null) throw refuse('notLinked')
  if (kith === undefined) throw refuse('unreachable')
  try {
    return await siteGateway(kith, viewer).stop(campaignId)
  } catch (error) {
    throw passOn(error)
  }
}
