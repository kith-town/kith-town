// Kith.town's own side of the privacy and settings words (`@kithtown/core/kith`,
// `kithtown/kith/core`): where its account and policy are, for a site that signs
// in through it. The general words, for any central account, are ./privacy's.
import type { HowToTopic } from './how-to'
import type { AccountSettings, CentralAccount } from './privacy'
import { accountSettings } from './privacy'

/** Set by a build (`define` in Vite or wrangler) that talks to another Kith.town: a staging site. */
declare const KITH_ORIGIN: string | undefined

/**
 * Kith.town as this build reaches it: `https://kith.town`, unless the build names another as
 * `KITH_ORIGIN`, a bundler `define` or, for pages rendered under Node, an environment variable.
 */
export const KITH_SITE: string =
  (typeof KITH_ORIGIN === 'string' && KITH_ORIGIN) ||
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.KITH_ORIGIN ||
  'https://kith.town'

/** Kith.town's Account page: sign-ins, email, reminders, notification channels, data. */
export const KITH_ACCOUNT_URL: string = `${KITH_SITE}/account`
/** Kith.town's own privacy policy. */
export const KITH_PRIVACY_URL: string = `${KITH_SITE}/privacy`

/** Kith.town's account as `privacyBasics`' `signIn`, for a site that signs in through it. */
export const KITH_ACCOUNT: CentralAccount = { name: 'Kith.town', url: KITH_ACCOUNT_URL }

/** What a site’s settings page shows for what lives on Kith.town. */
export function kithAccountSettings(_site: string): AccountSettings {
  return accountSettings(KITH_ACCOUNT)
}

export interface KithTopicOptions {
  /** The game site's name as it is written. */
  readonly site: string
  /** What the site keeps, a line each: "Your characters and their sheets". */
  readonly keeps: readonly string[]
  readonly action: HowToTopic['action']
}

/** A game site's "How to use" page on what lives there and what lives on Kith.town. */
export function kithTopic({ site, keeps, action }: KithTopicOptions): HowToTopic {
  return {
    slug: 'kith-town',
    title: `${site} and Kith.town`,
    summary: 'One account, and what lives on which site.',
    group: 'everyone',
    lede: `Characters and play are on ${site}. Scheduling is on Kith.town. One account signs you in to both.`,
    lists: [
      { heading: `On ${site}`, items: keeps },
      {
        heading: 'On Kith.town',
        items: [
          'Who’s in the campaign, on every site it’s linked to',
          'The schedule, and who can make it',
          'Session recaps',
          `Your sign-ins and email settings, on [your Kith.town account](${KITH_ACCOUNT_URL})`
        ]
      }
    ],
    notes: [
      '**You don’t have to visit Kith.town to play.** Your campaign’s page here has a Kith.town tab, with the next session, who’s coming and your own answer.'
    ],
    action
  }
}

/** The most words Kith.town keeps in one line or veil, and in one suggestion. */
export const LINE_MAX = 200
export const SUGGESTION_MAX = 2000

/** A subject that stays out of a campaign (a line), or out of view (a veil). Never whose it is. */
export interface SafetyLine {
  readonly id: string
  readonly kind: 'line' | 'veil'
  readonly body: string
}

/** A campaign's safety tools as Kith.town keeps them, for somebody in it. */
export interface CampaignSafety {
  /** Kith.town's id for the campaign. */
  readonly campaignId: string
  readonly lines: readonly SafetyLine[]
  /** The reader runs the campaign: they may change a line, or take it off. */
  readonly runs: boolean
  /** The codes of conduct it goes by, in Markdown: its own, and each of its GMs'. */
  readonly conduct: {
    readonly campaign: string | null
    readonly gms: readonly { readonly name: string; readonly body: string }[]
  }
}

/** What somebody does on a campaign's Safety tab. */
export type SafetyChange =
  | { readonly act: 'add'; readonly kind: SafetyLine['kind']; readonly body: string }
  | {
      readonly act: 'change'
      readonly id: string
      readonly kind: SafetyLine['kind']
      readonly body: string
    }
  | { readonly act: 'remove'; readonly id: string }
  | { readonly act: 'suggest'; readonly body: string; readonly anonymous: boolean }

/** A campaign's last session, until the next, as somebody in it has it from Kith.town. */
export interface SessionAfter {
  readonly sessionId: string
  readonly startsAt: number
  /** What was written about it, its GM's words where there are any. */
  readonly recap: { readonly body: string } | null
  /** Where to read every recap of it. */
  readonly url: string
  /** Where its GM writes the recap. Null for anybody else, and once there is one. */
  readonly writeUrl: string | null
  /** Where its GM finds the next date. Null for anybody else, and once there is one. */
  readonly dateUrl: string | null
  /** When the next one is, unix seconds. */
  readonly next: number | null
}

/** How somebody hears about sessions away from their Inbox on Kith.town: nothing there, for `here`. */
export type HearBy = 'email' | 'discord' | 'here'

/** What somebody in a linked campaign picked, for every campaign they are in on Kith.town. */
export interface CampaignHearing {
  /** Null until they pick, and for a mix of older settings. */
  readonly by: HearBy | null
  /** Nothing need ask them again. Email with no address yet still asks for one. */
  readonly answered: boolean
  /** Where emails go, or would. Null for somebody signed in with Discord alone. */
  readonly address: string | null
  /** They have a Discord the bot could DM. */
  readonly discord: boolean
}

/** One thing waiting on somebody in their Inbox on Kith.town. */
export interface WaitingItem {
  readonly id: string
  /** What it is, in one line. */
  readonly title: string
  readonly campaign: string | null
  /** When it started waiting, unix seconds. */
  readonly at: number
  /** Where to answer it. */
  readonly url: string
}

/** A character of theirs that their GM edited, on a game site. */
export interface WaitingEdit {
  /** The character's, as the site's own notice of the edit has it. */
  readonly id: string
  readonly name: string
  /** When the newest edit was made, in milliseconds. */
  readonly at: number
  /** Its page here. */
  readonly href: string
}

/** What waits on somebody signed in to a game site, for the count in its header. */
export interface Waiting {
  /** Whose it is, by the site's own id: a page drawn for somebody else shows none of it. */
  readonly account: string
  /** Newest first. */
  readonly items: readonly WaitingItem[]
  readonly edits: readonly WaitingEdit[]
}

export type {
  WikiAct,
  WikiAnswers,
  WikiAsk,
  WikiAsks,
  WikiEdit,
  WikiFrom,
  WikiKind,
  WikiLink,
  WikiList,
  WikiMark,
  WikiMention,
  WikiPage,
  WikiRow,
  WikiSelection,
  WikiView,
  WikiWriting
} from './kith-wiki'
export {
  byKind,
  finder,
  kindNamed,
  kindOne,
  linksIn,
  nameKey,
  sameName,
  WIKI_KINDS,
  WIKI_LIMITS,
  WIKI_MARKS,
  WIKI_PICTURE_BYTES,
  WIKI_PICTURE_TYPES,
  wikiLinks,
  wikiMark,
  wikiQuery,
  wikiViewOf,
  withoutLinks
} from './kith-wiki'
