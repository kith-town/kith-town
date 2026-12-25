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
 *   - {@link shownOf} and {@link renamedOf}: what `KithSite.shown` and `renamed` are told, checked;
 *   - {@link charactersOf}: which campaign's characters `KithSite.characters` is asked for, checked;
 *   - {@link stoppedOf}, {@link StopState} and {@link tellStop}: the stop sign, which Kith runs for
 *     every site, as a site's live room keeps it;
 *   - {@link forgetKithCharacters}: a deleted account's characters off Kith too;
 *   - {@link kithNamesHere}: Kith's names for somebody, less this site's own
 *     accounts, as sign-in reads them;
 *   - {@link siteGateway}, {@link kithTableOf}, {@link linkKithTable},
 *     {@link answerKithSession}, {@link syncKithSeat}, {@link pressKithStop} and
 *     {@link resumeKithStop}: Kith's gateway as a signed-in player, each refusal a {@link KithRefusal}
 *     with a code the site turns into its own words;
 *   - {@link campaignCopyOf}, {@link linkAskOf}, {@link askKithChange} and {@link newestCopy}: the
 *     copy a site keeps of a linked campaign, and how it asks Kith to change one;
 *   - {@link kithPicks}, {@link pickOnKith} and {@link KithStartRefusal}: starting a campaign that
 *     Kith keeps, and why it can't be;
 *   - {@link kithSafety}: what a campaign's Safety tab reads and writes there;
 *   - {@link answerKithWiki}: its Wiki tab's requests, answered.
 *
 * Unbound, away or refusing, Kith shows nothing and the site's game plays on.
 */

import type {
  AgendaEntry,
  CampaignCopy,
  CopyAnswer,
  KithBinding,
  KithClient,
  ManagedTable,
  ManagedTableMissing,
  SiteLinkAnswer,
  SiteLinkAsk
} from '@kithtown/client'
import { kithCampaignId, managedTable, readManagedTable } from '@kithtown/client'
import { siteGateway } from './gateway'
import type { KithPersonInput } from './names'
import { DISCORD_ID, isDiscord, isKithPerson, kithNames } from './names'
import { KithRefusal, passOn, refuse } from './refusal'
import type { StoppedAnswer, StoppedInput } from './stop'
import type { SeatInput, UnseatInput } from './seats'
import type { CharactersInput, RenamedInput, ShownInput } from './told'
import { KITH_CAMPAIGN_ID } from './told'

export type { KithChange, KithLinkAsk } from './copy'
export { askKithChange, campaignCopyOf, linkAskOf, newestCopy } from './copy'
export { siteGateway } from './gateway'
export type { KithPersonInput } from './names'
export { isKithPerson, kithNames, kithNamesHere } from './names'
export type {
  StopPress,
  StopSeen,
  StopState,
  StopTold,
  StopUp,
  StopViewer,
  StoppedAnswer,
  StoppedInput
} from './stop'
export {
  forgetStopPresser,
  hearKithStop,
  liftStop,
  NO_STOP,
  pressStop,
  stopSeen,
  stopTaken,
  stoppedOf,
  tellStop
} from './stop'
export type { KithRefusalCode } from './refusal'
export { KithRefusal } from './refusal'
export { kithSafety, safetyChangeOf } from './safety'
export type { SeatInput, UnseatInput } from './seats'
export type { KithStartRefusalCode } from './start'
export { KithStartRefusal, kithCampaignName, kithPicks, kithSaidNo, pickOnKith } from './start'
export type { CharactersInput, RenamedInput, ShownInput } from './told'
export { charactersOf, KITH_CAMPAIGN_ID, renamedOf, shownOf } from './told'
export type { KithWikiOptions } from './wiki'
export { answerKithWiki } from './wiki'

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

/** A Discord username (lowercase, 2 to 32 of letters, digits, `_` and `.`). */
const DISCORD_USERNAME: RegExp = /^[a-z0-9_.]{2,32}$/

/** `provision`'s input, read ({@link provisionInput}): the GM, and the table they made on Kith. */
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

/**
 * The person Kith sent, as {@link kithNames} names them, or a refusal: their
 * Discord id alone, or with `withoutDiscord` every name of anybody Kith names.
 */
function personOf(
  input: Record<string, unknown>,
  withoutDiscord = false
): { discordId: string; aliases: string[] } {
  if (!withoutDiscord) {
    const { discordId } = input
    if (!isDiscord(discordId)) throw new ProvisionRefusal('Not a Discord account')
    return { discordId, aliases: [] }
  }
  const [discordId, ...aliases] = kithNames(input)
  if (discordId === undefined) throw new ProvisionRefusal('Not a Kith.town account')
  return { discordId, aliases }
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
  const { discordId, aliases } = personOf(input, words.withoutDiscord)
  const kithCampaignId = campaignIdOf(input.kithCampaignId)
  const { campaignName, username, name } = input
  if (typeof campaignName !== 'string' || campaignName.trim() === '')
    throw new ProvisionRefusal(`A ${words.game ?? 'campaign'} needs a name`)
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
  const { discordId, aliases } = personOf(input, words.withoutDiscord)
  const kithCampaignId = campaignIdOf(input.kithCampaignId)
  const gameId = input[words.idKey ?? 'gameId']
  if (typeof gameId !== 'string' || gameId === '')
    throw new ProvisionRefusal(`Not a ${words.game ?? 'campaign'}`)
  return {
    discordId,
    aliases,
    gameId,
    kithCampaignId
  }
}

/** What Kith sends `KithSite.provision`; a site reads it with {@link provisionInput}. */
export interface ProvisionCall extends KithPersonInput {
  username?: string
  name: string
  avatarUrl: string | null
  kithCampaignId: string
  campaignName: string
}

/** Somebody Kith names and a Kith table, for `KithSite.seated`. */
export interface SeatedInput extends KithPersonInput {
  kithCampaignId: string
}

/** What `KithSite.seated` answers: whether they play there, and who runs the game there. */
export interface Seated {
  seated: boolean
  /** Null when no game there is linked to it, or `several` are. */
  gm: string | null
  /** More than one game there is linked to it, so no one GM can be named. */
  several?: true
}

/** What `KithSite.account` answers: whether they have an account there, and the page that manages it. */
export interface SiteAccount {
  held: boolean
  url: string
}

/** A player's character on a site's campaign, as it is there now. */
export interface PlayedCharacter {
  /** The player, as the site names people to Kith: their Discord id, or `account:<id>`. */
  person: string
  name: string
  /** Its sheet's address on the site, or null when it is private. */
  sheetUrl: string | null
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
  provision(input: ProvisionCall): Promise<KithSiteAnswer<Made>>
  adopt(input: AdoptCall): Promise<KithSiteAnswer<Made>>
  seat(input: SeatInput): Promise<KithSiteAnswer<Made>>
  /**
   * Take a player off the game linked to the Kith table, as their own leaving
   * there would. Somebody not seated there is `ok` already. Keeps no removal:
   * they may be seated again, by either site's invite. Without it, Kith asks a
   * few times over the weeks after, and the player stays seated on the site.
   */
  unseat?(input: UnseatInput): Promise<KithSiteAnswer<object>>
  seated(input: SeatedInput): Promise<Seated>
  account(input: KithPersonInput): Promise<SiteAccount>
  shown(input: ShownInput): Promise<{ ok: true }>
  renamed(input: RenamedInput): Promise<{ ok: true }>
  /** Whether the site has a campaign linked to this one: asked before it is told anything about anybody. */
  linked(input: { kithCampaignId: string }): Promise<boolean>
  /** The stop sign went up or came down on Kith. `lifted`: what it has up that was taken down on the site. */
  stopped(input: StoppedInput): Promise<StoppedAnswer>
  /**
   * The campaign as it is on Kith now ({@link campaignCopyOf}): kept whole when its `number` is
   * higher than the one the site has, let go otherwise. A site with this and `link` is told no
   * campaign it links from then on by `seat`, `unseat`, `shown` or `renamed`; Kith still asks
   * `linked` and `seated` once, of those linked before. Its `channel` is Kith's for the campaign:
   * one picked on the site, as for its dice rolls, is the site's own and stays as it is.
   */
  campaign?(copy: CampaignCopy): Promise<CopyAnswer>
  /** Link a campaign of the site's to Kith's, or make one ({@link linkAskOf}), and say what it has. */
  link?(ask: SiteLinkAsk): Promise<SiteLinkAnswer>
  /**
   * Who plays which character on the site's campaign linked to Kith's, as it is this moment
   * ({@link charactersOf}). Kith asks each time it shows them and keeps none, so a site with this
   * has no need of {@link syncKithSeat}. A player left out has no character there. A site that
   * can't say, or has no such campaign, refuses or throws, never answers an empty list: Kith then
   * says the characters couldn't be loaded.
   */
  characters?(input: CharactersInput): Promise<KithSiteAnswer<{ characters: PlayedCharacter[] }>>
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

/** A Kith table as `client` sees it, or why not. Kith saying something odd counts as away. */
export function readKithTable(
  client: KithClient,
  campaignId: string
): Promise<ManagedTable | ManagedTableMissing> {
  return readManagedTable(client, campaignId).catch(() => 'away' as const)
}

/** A Kith table as `client` sees it, or null: Kith away, refusing or saying something odd. */
export function kithTableOf(client: KithClient, campaignId: string): Promise<ManagedTable | null> {
  return managedTable(client, campaignId).catch(() => null)
}

/**
 * The Kith table a pasted `link` names, as `viewer` sees it, for the site to
 * link its game to: only one they run. Refuses `notALink`, `unreachable`,
 * `notFound` or `notYours`. The site stores the link and binds its channel.
 */
export async function linkKithTable(
  kith: KithBinding | undefined,
  viewer: string,
  link: string
): Promise<ManagedTable> {
  const campaignId = kithCampaignId(link)
  if (campaignId === undefined) throw refuse('notALink')
  if (kith === undefined) throw refuse('unreachable')
  const table = await readKithTable(siteGateway(kith, viewer), campaignId)
  if (table === 'away') throw refuse('unreachable')
  if (table === 'refused') throw refuse('notFound')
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
  if (table.next?.sessionId !== sessionId) throw refuse('notNext')
  // Kith would take it, and a late Out puts the evening on hold in the middle of it.
  if (table.next.startsAt * 1000 <= Date.now())
    throw new KithRefusal('kith', 409, 'That session has already started.')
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
  // What the answer does to the rule Kith decides by, so a card can't contradict it.
  // Somebody else's Out may not count, and only Kith knows when a hold is over.
  const { rule, required } = next.quorum
  const saidIn = next.quorum.saidIn + (intent === 'in' ? 1 : 0) - (before === 'in' ? 1 : 0)
  const saidOut = Math.max(
    0,
    next.quorum.saidOut + (intent === 'out' ? 1 : 0) - (before === 'out' ? 1 : 0)
  )
  const vetoed = rule === 'unanimous' && intent === 'out'
  const met =
    rule === 'unanimous' ? next.quorum.met && !vetoed : required !== null && saidIn >= required
  // The In that reaches the count confirms it, on hold or not.
  const confirms = rule === 'quorum' && met && !next.quorum.met
  const state = confirms ? 'CONFIRMED' : next.state
  return {
    ...next,
    state,
    myIntent: intent,
    tally,
    quorum: {
      ...next.quorum,
      state,
      saidIn,
      saidOut,
      met,
      confirmed: confirms || next.quorum.confirmed
    },
    inJeopardy: !confirms && (next.inJeopardy || vetoed)
  }
}

/** Kith's limit on a character's name (`CHARACTER_LIMITS` in Kith's hub). */
const KITH_NAME_LIMIT = 80

/** Kith's limit on a sheet link (`CHARACTER_LIMITS` in Kith's hub). */
const KITH_SHEET_URL_LIMIT = 500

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
 * edited there is put right. Null takes the site's own character off the seat,
 * for a player who plays none now, and leaves any other. Nothing for a GM's
 * seat or a blank name. Answers whether the seat now shows it; Kith refusing
 * or away answers false and changes nothing here.
 */
export async function syncKithSeat(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string,
  character: KithSeatCharacter | null
): Promise<boolean> {
  const name = character && seatName(character.name)
  const sheetUrl = character && sheetUrlOf(character.sheetUrl)
  if (kith === undefined || name === '') return false
  try {
    const client = siteGateway(kith, viewer)
    if (character === null) {
      // Kith knows whose it is, on a seat its roster doesn't show too (a ghost's).
      await client.character(campaignId, { name: null, sheetUrl: null })
      return true
    }
    const { roster } = await client.roster(campaignId)
    const seat = roster.find(s => s.mine && s.role === 'player')
    if (seat === undefined) return false
    // One Kith doesn't know for a site's is sent again, so it can be taken off later.
    const same =
      seat.character === name && seat.sheetUrl === sheetUrl && seat.characterSite !== undefined
    if (!same) await client.character(campaignId, { name, sheetUrl })
    return true
  } catch (error) {
    console.warn('[kith] putting a character on its Kith seat failed', error)
    return false
  }
}

/** The stop sign's half of Kith's gateway, for a site: refusals as {@link KithRefusal}. */
async function stopCall<T>(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null,
  call: (client: KithClient, campaignId: string) => Promise<T>
): Promise<T> {
  if (campaignId === null) throw refuse('notLinked')
  if (kith === undefined) throw refuse('unreachable')
  try {
    return await call(siteGateway(kith, viewer), campaignId)
  } catch (error) {
    throw passOn(error)
  }
}

/**
 * The stop sign, pressed for the linked Kith table: Kith runs it for every
 * site. `id` is the site's own for the press ({@link StopState}). Refuses
 * `notLinked`, `unreachable` or Kith's own `kith`.
 */
export function pressKithStop(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null,
  id?: string
): Promise<Awaited<ReturnType<KithClient['stop']>>> {
  return stopCall(kith, viewer, campaignId, (client, campaign) => client.stop(campaign, id))
}

/** The presses taken down on the site ({@link liftStop}), taken down on Kith too. Refuses as {@link pressKithStop}. */
export async function resumeKithStop(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null,
  ids: readonly string[]
): Promise<void> {
  await stopCall(kith, viewer, campaignId, (client, campaign) => client.resume(campaign, ids))
}
