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
 *   - {@link accountsOfKith} and {@link accountForKith}: whose account here somebody Kith names is;
 *   - {@link KeptCampaigns}, {@link linkOnKith}, {@link changeOnKith} and {@link checkKithCopies}:
 *     a site's linked campaigns, stored its own way and linked, changed and checked as every site's;
 *   - {@link charactersOf}: which campaign's characters `KithSite.characters` is asked for, checked;
 *   - {@link stoppedOf}, {@link StopState} and {@link tellStop}: the stop sign, which Kith runs for
 *     every site, as a site's live room keeps it;
 *   - {@link forgetKithCharacters}: a deleted account's characters off Kith too;
 *   - {@link kithNamesHere}: Kith's names for somebody, less this site's own
 *     accounts, as sign-in reads them;
 *   - {@link siteGateway}, {@link kithTableOf}, {@link linkKithTable},
 *     {@link answerKithSession}, {@link pressKithStop} and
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
  SiteLinkAnswer,
  SiteLinkAsk
} from '@kithtown/client'
import { kithCampaignId } from '@kithtown/client'
import { siteGateway } from './gateway'
import type { KithPersonInput } from './names'
import { isKithPerson } from './names'
import { kithTableOf, readKithTable } from './read'
import { KithRefusal, passOn, ProvisionRefusal, refuse } from './refusal'
import type { StoppedAnswer, StoppedInput } from './stop'
import type { CharactersInput } from './told'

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
export { KithRefusal, ProvisionRefusal } from './refusal'
export type { KithNamed } from './accounts'
export { accountForKith, accountsOfKith, kithKnows, personOnCopy } from './accounts'
export type { CampaignToLink, KeptCampaigns, KeptCopy, NotChangedOnKith, SiteSide } from './keep'
export { changeOnKith, checkKithCopies, goneOnKith, linkOnKith } from './keep'
export { kithTableOf, readKithTable } from './read'
export { kithSafety, safetyChangeOf } from './safety'
export type { KithStartRefusalCode } from './start'
export { KithStartRefusal, kithCampaignName, kithPicks, kithSaidNo, pickOnKith } from './start'
export type { CharactersInput } from './told'
export { charactersOf, KITH_CAMPAIGN_ID } from './told'
export type { KithWikiOptions } from './wiki'
export { answerKithWiki } from './wiki'

/** What a `KithSite` call answers Kith: what was made, or why not in words for the GM. */
export type KithSiteAnswer<T extends object> = ({ ok: true } & T) | { ok: false; refusal: string }

/** The props Kith's service binding sets on a site's `KithSite` entrypoint. */
export interface KithSiteProps {
  caller?: string
}

/**
 * Throws unless the binding that calls says it is Kith's (`caller: 'kith'`). Only a Worker on the
 * site's Cloudflare account can bind it, which is the access control; the prop is a label, so one
 * made for something else (a preview, a test) is a mistake in its set-up and is refused.
 */
export function fromKith(props: KithSiteProps | undefined): void {
  if (props?.caller !== 'kith') throw new Error('not_kith')
}

/**
 * One of Kith's calls to a site's `KithSite`, answered: only to Kith ({@link fromKith}). A
 * {@link ProvisionRefusal} answers `{ ok: false, refusal }`; anything else is
 * logged here and reaches Kith as a bare `<call>_failed`, its text kept back.
 */
export async function kithSiteAnswer<T extends object>(
  props: KithSiteProps | undefined,
  call: string,
  work: () => Promise<T>
): Promise<KithSiteAnswer<T>> {
  fromKith(props)
  try {
    return { ok: true, ...(await work()) }
  } catch (error) {
    if (error instanceof ProvisionRefusal) return { ok: false, refusal: error.message }
    console.error(`Kith.town’s ${call} failed`, error)
    throw new Error(`${call}_failed`)
  }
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

/**
 * A game site's `KithSite` entrypoint: the one contract Kith's service binding
 * calls and every site's entrypoint class implements, so a mismatch on either
 * side is a type error.
 */
export interface KithSite {
  account(input: KithPersonInput): Promise<SiteAccount>
  /** The stop sign went up or came down on Kith. `lifted`: what it has up that was taken down on the site. */
  stopped(input: StoppedInput): Promise<StoppedAnswer>
  /**
   * The campaign as it is on Kith now ({@link campaignCopyOf}): kept whole when its `number` is
   * higher than the one the site has, let go otherwise. Its `channel` is Kith's for the campaign:
   * one picked on the site, as for its dice rolls, is the site's own and stays as it is.
   */
  campaign(copy: CampaignCopy): Promise<CopyAnswer>
  /** Link a campaign of the site's to Kith's, or make one ({@link linkAskOf}), and say what it has. */
  link(ask: SiteLinkAsk): Promise<SiteLinkAnswer>
  /**
   * Who plays which character on the site's campaign linked to Kith's, as it is this moment
   * ({@link charactersOf}). Kith asks each time it shows them and keeps none until the campaign is
   * over. A player left out has no character there. A site that can't say, or has no such
   * campaign, refuses or throws, never answers an empty list: Kith then says the characters
   * couldn't be loaded.
   */
  characters(input: CharactersInput): Promise<KithSiteAnswer<{ characters: PlayedCharacter[] }>>
}

/**
 * Before a site deletes the account of `viewer` ({@link KITH_PERSON}): their
 * characters from the site go from Kith too (`names`: every one they have
 * here, cut as Kith cuts them). Throws a {@link KithRefusal} when Kith
 * could not do it, so the site keeps the account and asks the player to try
 * again. A campaign that ends meanwhile keeps who played whom in it: ask once more when the
 * account is gone, best effort. With no binding (a preview), or for somebody Kith cannot name (a test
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

/** A character's name as a seat keeps it: trimmed again once cut, so the two compare equal. */
const seatName = (name: string): string => name.trim().slice(0, KITH_NAME_LIMIT).trim()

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
