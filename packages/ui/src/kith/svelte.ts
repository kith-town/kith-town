// Svelte needs no wrapper: Svelte 5 sets a custom element's properties and
// listens for its events directly. This entry adds the elements' types to
// Svelte's markup. Import it once for types, and each element for its tag:
//
//   <script>
//     import '@kithtown/ui/kith/managed-by'
//     import type {} from '@kithtown/ui/kith/svelte'
//   </script>
//   <st-managed-by name={table.name} href={table.url} />
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import type { HTMLAttributes } from 'svelte/elements'
import type {
  CampaignCardAnswerDetail,
  CampaignCardData,
  CampaignCardVariant,
  CampaignCardWaiting
} from './campaign-card'
import type { SafetySend } from './safety'
import type { WikiDoor, WikiGo, WikiView } from './wiki'
import type { KithSideReader } from './side'
import type { CampaignPersonShown } from './people'
import type { LinkChoice, LinkTable } from './link-dialog'
import type { SignInPaths, SignInView } from './sign-in'

/** What every element takes: the attributes any HTML element does. */
type Base = HTMLAttributes<HTMLElement>

declare module 'svelte/elements' {
  interface SvelteHTMLElements {
    'st-campaign-card': Base & {
      readonly campaign?: CampaignCardData | undefined
      readonly variant?: CampaignCardVariant | undefined
      readonly href?: string | undefined
      readonly target?: string | undefined
      readonly 'time-zone'?: string | undefined
      readonly 'open-label'?: string | undefined
      readonly 'running-label'?: string | undefined
      readonly 'forming-label'?: string | undefined
      readonly 'break-label'?: string | undefined
      readonly 'ended-label'?: string | undefined
      readonly 'next-label'?: string | undefined
      readonly 'seat-label'?: string | undefined
      readonly 'seats-label'?: string | undefined
      readonly 'full-label'?: string | undefined
      readonly 'by-label'?: string | undefined
      readonly 'mine-label'?: string | undefined
      readonly 'asked-label'?: string | undefined
      readonly 'gm-label'?: string | undefined
      readonly 'player-label'?: string | undefined
      readonly 'players-label'?: string | undefined
      readonly 'session-label'?: string | undefined
      readonly 'nothing-label'?: string | undefined
      readonly 'concluded-label'?: string | undefined
      readonly 'set-up-label'?: string | undefined
      readonly 'who-label'?: string | undefined
      readonly 'answer-label'?: string | undefined
      readonly 'in-label'?: string | undefined
      readonly 'maybe-label'?: string | undefined
      readonly 'out-label'?: string | undefined
      readonly 'channel-label'?: string | undefined
      readonly 'channel-open-label'?: string | undefined
      readonly 'channel-name-label'?: string | undefined
      readonly 'no-channel-label'?: string | undefined
      readonly 'coming-label'?: string | undefined
      readonly 'recap-label'?: string | undefined
      readonly 'kith-label'?: string | undefined
      readonly 'schedule-label'?: string | undefined
      readonly waiting?: CampaignCardWaiting | undefined
      readonly 'now-label'?: string | undefined
      readonly 'locked-label'?: string | undefined
      readonly 'hold-label'?: string | undefined
      readonly 'hold-gm-label'?: string | undefined
      readonly 'needs-label'?: string | undefined
      readonly 'counted-in-label'?: string | undefined
      readonly 'called-off-label'?: string | undefined
      readonly 'set-up-quiet-label'?: string | undefined
      readonly 'reminders-label'?: string | undefined
      readonly 'loading-label'?: string | undefined
      readonly 'pending-label'?: string | undefined
      readonly 'away-label'?: string | undefined
      readonly 'unseated-label'?: string | undefined
      readonly 'heading-level'?: number | undefined
      readonly 'reminders-href'?: string | undefined
      /** Member variant: the reader picked an answer; save it and hand back `campaign` with it. */
      readonly 'onst-answer'?: (event: CustomEvent<CampaignCardAnswerDetail>) => void
    }
    'st-campaign-row': Base & {
      readonly campaign?: CampaignCardData | undefined
      readonly href?: string | undefined
      readonly 'time-zone'?: string | undefined
      readonly 'running-label'?: string | undefined
      readonly 'forming-label'?: string | undefined
      readonly 'break-label'?: string | undefined
      readonly 'ended-label'?: string | undefined
      readonly 'seat-label'?: string | undefined
      readonly 'seats-label'?: string | undefined
      readonly 'full-label'?: string | undefined
      readonly 'gm-label'?: string | undefined
      readonly 'heading-level'?: number | undefined
    }
    'st-campaign': Base & {
      readonly 'rail-label'?: string | undefined
      readonly halves?: boolean | undefined
    }
    'st-safety': Base & {
      /** Makes a change, or with none reads, and answers how it is now. */
      readonly send?: SafetySend | undefined
      readonly 'x-card'?: boolean | undefined
      readonly runner?: string | undefined
      readonly runs?: boolean | undefined
    }
    'st-wiki': Base & {
      /** The site's way to Kith.town (`wikiDoor`); the same one while the campaign is the same. */
      readonly door?: WikiDoor | undefined
      /** What is open; none is the whole list. */
      readonly view?: WikiView | undefined
      /** The address of a view on the site. */
      readonly to?: ((view: WikiView) => string) | undefined
      readonly runner?: string | undefined
      /** The site's name for this reader in this campaign, which words not saved yet are kept under. */
      readonly drafts?: string | undefined
      /** A press in the wiki opened a view: put it in the address. */
      readonly 'onst-wiki-go'?: (event: CustomEvent<WikiGo>) => void
    }
    'st-kith-tab': Base & {
      /** The campaign's Kith.town side; the same one while the campaign is the same. */
      readonly reader?: KithSideReader | undefined
      readonly runs?: boolean | undefined
      readonly runner?: string | undefined
      readonly 'setup-label'?: string | undefined
      readonly 'away-label'?: string | undefined
      readonly 'unseated-label'?: string | undefined
      readonly 'plays-on-label'?: string | undefined
      readonly 'shown-label'?: string | undefined
      readonly 'hidden-label'?: string | undefined
      readonly 'again-label'?: string | undefined
    }
    'st-campaign-people': Base & {
      readonly people?: readonly CampaignPersonShown[] | undefined | undefined
      readonly 'runs-label'?: string | undefined
      readonly 'players-label'?: string | undefined
      readonly 'empty-label'?: string | undefined
      readonly 'no-character-label'?: string | undefined
    }
    'st-link-dialog': Base & {
      readonly open?: boolean | undefined
      readonly site?: string | undefined
      readonly keeps?: string | undefined
      readonly returns?: string | undefined
      readonly 'signed-out'?: boolean | undefined
      readonly linked?: boolean | undefined
      readonly away?: boolean | undefined
      readonly tables?: readonly LinkTable[] | undefined
      readonly busy?: boolean | undefined
      readonly error?: string | undefined
      readonly 'onst-link'?: (event: CustomEvent<LinkChoice>) => void
      readonly 'onst-retry'?: (event: CustomEvent<null>) => void
      readonly 'onst-cancel'?: (event: CustomEvent<null>) => void
    }
    'st-managed-by': Base & {
      readonly name?: string | undefined
      readonly href?: string | undefined
      readonly target?: string | undefined
    }
    'st-sign-in': Base & {
      readonly view?: SignInView | undefined
      readonly methods?: string | undefined
      readonly site?: string | undefined
      /** Whose account this is, where it is not this site's own: `Kith.town`. */
      readonly account?: string | undefined
      /** What the page is for, in place of "Sign in to …": making an account and signing in then stand side by side. */
      readonly heading?: string | undefined
      /** Why somebody was sent here, above the form. */
      readonly reason?: string | undefined
      readonly sites?: Readonly<Record<string, string>> | undefined
      readonly to?: string | undefined
      readonly token?: string | undefined
      readonly 'sign-in-href'?: string | undefined
      readonly 'sign-up-href'?: string | undefined
      readonly 'forgot-href'?: string | undefined
      readonly 'cookie-prefix'?: string | undefined
      readonly paths?: Partial<SignInPaths> | undefined
      /** Before it goes to `to` after a sign-in; cancel it to go yourself. */
      readonly 'onst-signed-in'?: (event: CustomEvent<{ readonly to: string }>) => void
    }
  }
}
