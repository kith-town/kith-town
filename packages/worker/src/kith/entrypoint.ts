// The entrypoint Kith's service binding calls on a site, and how its calls are answered (see ./index.ts).
import type { CampaignCopy, CopyAnswer, SiteLinkAnswer, SiteLinkAsk } from '@kithtown/client'
import type { KithPersonInput } from './names'
import { ProvisionRefusal } from './refusal'
import type { StoppedAnswer, StoppedInput } from './stop'
import type { CharactersInput } from './told'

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
