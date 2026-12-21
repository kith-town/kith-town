// Svelte needs no wrapper: Svelte 5 sets a custom element's properties and
// listens for its events directly. This entry adds the elements' types to
// Svelte's markup. Import it once for types, and each element for its tag:
//
//   <script>
//     import '@kithtown/ui/search'
//     import type {} from '@kithtown/ui/svelte'
//   </script>
//   <st-search filter results={items} onst-select={e => go(e.detail.result)} />
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import type { HTMLAttributes } from 'svelte/elements'
import type { BackupImporter, StImportErrorEvent } from './backup-tools'
import type { Space, BoxTone } from './box'
import type { ButtonVariant } from './button'
import type {
  CampaignCardAnswerDetail,
  CampaignCardData,
  CampaignCardVariant
} from './campaign-card'
import type { StCountChangeEvent } from './clock'
import type { StCloseEvent } from './dialog'
import type { DiscordReplySample } from './discord-reply'
import type { FieldType } from './field'
import type { StampVariant } from './jrvs-works-stamp'
import type { StInstallEvent } from './install-prompt'
import type { StTickEvent } from './licence-tick'
import type { LiveMode, LiveTab, StLiveOpenEvent } from './live'
import type { NoteTone } from './note'
import type { PackEditorStatus } from './pack-editor'
import type { PageWidth } from './page'
import type { StToggleEvent } from './popover'
import type { ReportQueueData, StModerateEvent } from './report-queue'
import type {
  SearchResult,
  StOptionEvent,
  StSearchEvent,
  StSelectEvent,
  StSubmitEvent
} from './search'
import type { SegmentedOption } from './segmented'
import type { SelectOption } from './select'
import type { ShareChoice, ShareVisibility, StShareChangeEvent } from './share'
import type { SignInPaths, SignInView } from './sign-in'
import type { Stat } from './stat-block'
import type { StateKind } from './state'
import type { StatusTone } from './status'
import type { StTabsChangeEvent } from './tabs'
import type { ThemeChoice, StThemeEvent } from './theme-toggle'
import type { ToasterIcons, ToasterPosition } from './toaster'
import type { TrackShape } from './track'
import type { VisibilityAudience } from './visibility'

/** What every element takes: the attributes any HTML element does. */
type Base = HTMLAttributes<HTMLElement>

declare module 'svelte/elements' {
  interface SvelteHTMLElements {
    'st-account-menu': Base & {
      readonly name?: string | undefined
      readonly avatar?: string | undefined
      readonly 'sign-in-href'?: string | undefined
      readonly 'sign-in-label'?: string | undefined
      readonly 'sign-up-href'?: string | undefined
      readonly 'sign-up-label'?: string | undefined
      readonly 'sign-out-href'?: string | undefined
      readonly 'sign-out-label'?: string | undefined
      readonly unavailable?: boolean | undefined
      readonly 'unavailable-label'?: string | undefined
      readonly open?: boolean | undefined
      /** A menu of the site's own trigger (slot `trigger`) and `role="menuitem"` rows. */
      readonly native?: boolean | undefined
      /** The menu's name, in `native`. */
      readonly label?: string | undefined
      /** The menu opened or closed (`native`). */
      readonly 'onst-toggle'?: (event: CustomEvent<{ readonly open: boolean }>) => void
      /** Before sign-out POSTs; cancel it to sign out yourself and stay on the page. */
      readonly 'onst-sign-out'?: (event: CustomEvent<Record<string, never>>) => void
    }
    'st-backup-tools': Base & {
      readonly noun?: string | undefined
      readonly count?: number | undefined
      readonly large?: boolean | undefined
      readonly failed?: string | undefined
      readonly importer?: BackupImporter | undefined
      readonly 'onst-export'?: (event: CustomEvent<null>) => void
      readonly 'onst-import-error'?: (event: StImportErrorEvent) => void
    }
    'st-box': Base & {
      readonly label?: string | undefined
      readonly tone?: BoxTone | undefined
      readonly pad?: Space | undefined
      readonly flush?: boolean | undefined
      readonly native?: boolean | undefined
    }
    'st-button': Base & {
      readonly variant?: ButtonVariant | undefined
      readonly size?: 'md' | 'sm' | undefined
      readonly type?: 'button' | 'submit' | 'reset' | undefined
      readonly href?: string | undefined
      readonly target?: string | undefined
      readonly rel?: string | undefined
      readonly toggle?: boolean | undefined
      readonly pressed?: boolean | undefined
      readonly disabled?: boolean | undefined
      readonly busy?: boolean | undefined
      readonly label?: string | undefined
      /** The control is the native <button> or <a> passed as the child. */
      readonly native?: boolean | undefined
    }
    'st-campaign-card': Base & {
      readonly campaign?: CampaignCardData | undefined
      readonly variant?: CampaignCardVariant | undefined
      readonly href?: string | undefined
      readonly target?: string | undefined
      readonly 'open-label'?: string | undefined
      readonly 'running-label'?: string | undefined
      readonly 'forming-label'?: string | undefined
      readonly 'next-label'?: string | undefined
      readonly 'seat-label'?: string | undefined
      readonly 'seats-label'?: string | undefined
      readonly 'full-label'?: string | undefined
      readonly 'by-label'?: string | undefined
      readonly closed?: boolean | undefined
      readonly 'session-label'?: string | undefined
      readonly 'nothing-label'?: string | undefined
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
      readonly 'expand-label'?: string | undefined
      readonly 'collapse-label'?: string | undefined
      /** Member variant: the reader picked an answer; save it and hand back `campaign` with it. */
      readonly 'onst-answer'?: (event: CustomEvent<CampaignCardAnswerDetail>) => void
      /** Member variant: opened or closed. */
      readonly 'onst-toggle'?: (event: CustomEvent<{ readonly open: boolean }>) => void
    }
    'st-campaign-head': Base & {
      readonly heading?: string | undefined
    }
    'st-campaign': Base & {
      readonly 'rail-label'?: string | undefined
    }
    'st-checkbox': Base & {
      readonly checked?: boolean | undefined
      readonly disabled?: boolean | undefined
      readonly name?: string | undefined
      readonly value?: string | undefined
      readonly required?: boolean | undefined
      readonly native?: boolean | undefined
      /** Its name when it has no words. */
      readonly 'aria-label'?: string | undefined
    }
    'st-citation': Base & {
      readonly book?: string | undefined
      readonly page?: number | undefined
      readonly href?: string | undefined
      readonly printings?: number | undefined
      readonly separator?: string | undefined
    }
    'st-clock': Base & {
      readonly value?: number | undefined
      readonly segments?: number | undefined
      readonly label?: string | undefined
      readonly 'value-text'?: string | undefined
      readonly editable?: boolean | undefined
      readonly 'onst-change'?: (event: StCountChangeEvent) => void
    }
    'st-cluster': Base & {
      readonly gap?: Space | undefined
      readonly justify?: 'start' | 'center' | 'end' | 'between' | undefined
      readonly align?: 'center' | 'start' | 'baseline' | undefined
      readonly nowrap?: boolean | undefined
    }
    'st-confirm': Base & {
      readonly open?: boolean | undefined
      readonly heading?: string | undefined
      readonly message?: string | undefined
      readonly 'confirm-label'?: string | undefined
      readonly 'cancel-label'?: string | undefined
      readonly danger?: boolean | undefined
      readonly 'onst-confirm'?: (event: CustomEvent<null>) => void
      readonly 'onst-cancel'?: (event: CustomEvent<null>) => void
    }
    'st-data-table': Base
    'st-dialog': Base & {
      readonly open?: boolean | undefined
      readonly heading?: string | undefined
      readonly size?: 'default' | 'wide' | undefined
      readonly 'close-label'?: string | undefined
      readonly native?: boolean | undefined
      readonly alert?: boolean | undefined
      readonly contained?: boolean | undefined
      readonly initialFocus?: HTMLElement | null | undefined
      readonly returnFocus?: HTMLElement | null | undefined
      readonly 'onst-close'?: (event: StCloseEvent) => void
    }
    'st-discord-reply': Base & {
      readonly reply?: DiscordReplySample | undefined
      readonly label?: string | undefined
      readonly author?: string | undefined
      readonly avatar?: string | undefined
      readonly tag?: string | undefined
    }
    'st-entity-card': Base & {
      readonly name?: string | undefined
      readonly kicker?: string | undefined
      readonly href?: string | undefined
      readonly open?: boolean | undefined
      readonly 'link-label'?: string | undefined
      readonly expandable?: boolean | undefined
      readonly 'onst-toggle'?: (event: CustomEvent<{ readonly open: boolean }>) => void
    }
    'st-feed': Base & {
      readonly label?: string | undefined
    }
    'st-field': Base & {
      readonly label?: string | undefined
      readonly name?: string | undefined
      readonly value?: string | undefined
      readonly type?: FieldType | undefined
      readonly placeholder?: string | undefined
      readonly hint?: string | undefined
      readonly error?: string | undefined
      readonly required?: boolean | undefined
      readonly disabled?: boolean | undefined
      readonly multiline?: boolean | undefined
      readonly autocomplete?: string | undefined
      readonly native?: boolean | undefined
    }
    'st-footer': Base & {
      readonly label?: string | undefined
      readonly stamp?: StampVariant | undefined
      readonly 'stamp-target'?: string | undefined
    }
    'st-grid': Base & {
      readonly gap?: Space | undefined
      readonly min?: 'narrow' | 'wide' | undefined
    }
    'st-inbox-item': Base & {
      readonly heading?: string | undefined
      readonly time?: string | undefined
      readonly datetime?: string | undefined
    }
    'st-install-prompt': Base & {
      /** The site's own button, the element's child, is the control. */
      readonly native?: boolean | undefined
      readonly 'onst-install'?: (event: StInstallEvent) => void
    }
    'st-jrvs-works-stamp': Base & {
      readonly href?: string | undefined
      readonly target?: string | undefined
      readonly variant?: StampVariant | undefined
    }
    'st-kithtown-stamp': Base & {
      readonly href?: string | undefined
      readonly target?: string | undefined
      readonly 'mark-only'?: boolean | undefined
    }
    'st-licence-tick': Base & {
      readonly licence?: string | undefined
      readonly checked?: boolean | undefined
      readonly disabled?: boolean | undefined
      readonly 'onst-tick'?: (event: StTickEvent) => void
    }
    'st-live': Base & {
      readonly open?: LiveTab | undefined
      readonly mode?: LiveMode | undefined
      readonly 'main-label'?: string | undefined
      readonly 'side-label'?: string | undefined
      readonly 'bottom-label'?: string | undefined
      readonly 'tabs-label'?: string | undefined
      readonly 'tab-order'?: string | undefined
      readonly waiting?: string | undefined
      readonly 'waiting-label'?: string | undefined
      readonly 'onst-live-open'?: (event: StLiveOpenEvent) => void
    }
    'st-managed-by': Base & {
      readonly name?: string | undefined
      readonly href?: string | undefined
      readonly target?: string | undefined
    }
    'st-managed-panel': Base & {
      readonly heading?: string | undefined
      readonly href?: string | undefined
      readonly target?: string | undefined
      readonly when?: string | undefined
      readonly datetime?: string | undefined
    }
    'st-month': Base & {
      readonly month?: string | undefined
      readonly today?: string | undefined
      readonly 'week-start'?: 0 | 1 | undefined
      readonly locale?: string | undefined
      readonly heading?: string | undefined
    }
    'st-note': Base & {
      readonly tone?: NoteTone | undefined
      readonly heading?: string | undefined
      readonly inline?: boolean | undefined
      readonly href?: string | undefined
    }
    'st-offline-banner': Base
    'st-pack-editor': Base & {
      readonly status?: PackEditorStatus | undefined
      readonly refusals?: readonly string[] | undefined
    }
    'st-page': Base & {
      readonly width?: PageWidth | undefined
      readonly native?: boolean | undefined
    }
    'st-popover': Base & {
      readonly open?: boolean | undefined
      readonly side?: 'bottom' | 'top' | undefined
      readonly align?: 'start' | 'center' | 'end' | undefined
      readonly offset?: number | undefined
      readonly hover?: boolean | undefined
      readonly arrow?: boolean | undefined
      readonly label?: string | undefined
      readonly 'onst-toggle'?: (event: StToggleEvent) => void
    }
    'st-prose': Base
    'st-radio-group': Base & {
      readonly name?: string | undefined
      readonly value?: string | undefined
      readonly label?: string | undefined
      readonly required?: boolean | undefined
      readonly disabled?: boolean | undefined
      readonly inline?: boolean | undefined
      readonly 'aria-label'?: string | undefined
    }
    'st-radio': Base & {
      readonly value?: string | undefined
      readonly checked?: boolean | undefined
      readonly disabled?: boolean | undefined
      readonly native?: boolean | undefined
      /** Its name when it has no words. */
      readonly 'aria-label'?: string | undefined
    }
    'st-report-queue': Base & {
      readonly queue?: ReportQueueData | undefined
      readonly noun?: string | undefined
      readonly busy?: string | undefined
      readonly 'onst-moderate'?: (event: StModerateEvent) => void
    }
    'st-search': Base & {
      readonly label?: string | undefined
      readonly placeholder?: string | undefined
      readonly query?: string | undefined
      readonly results?: readonly SearchResult[] | undefined
      readonly filter?: boolean | undefined
      readonly autoactive?: boolean | undefined
      /** The children are the field and the list; the element drives them. */
      readonly own?: boolean | undefined
      readonly variant?: 'inline' | 'hero' | undefined
      readonly 'empty-label'?: string | undefined
      readonly 'onst-search'?: (event: StSearchEvent) => void
      readonly 'onst-select'?: (event: StSelectEvent) => void
      readonly 'onst-submit'?: (event: StSubmitEvent) => void
      readonly 'onst-option'?: (event: StOptionEvent) => void
    }
    'st-seat': Base & {
      readonly name?: string | undefined
      readonly player?: string | undefined
      readonly detail?: string | undefined
      readonly you?: boolean | undefined
      readonly away?: boolean | undefined
      readonly 'you-label'?: string | undefined
      readonly 'away-label'?: string | undefined
    }
    'st-segmented': Base & {
      readonly options?: readonly SegmentedOption[] | undefined
      readonly value?: string | undefined
      readonly multiple?: boolean | undefined
      readonly values?: readonly string[] | undefined
      readonly fill?: boolean | undefined
      readonly wrap?: boolean | undefined
      readonly label?: string | undefined
      readonly name?: string | undefined
      readonly disabled?: boolean | undefined
    }
    'st-select': Base & {
      readonly label?: string | undefined
      readonly name?: string | undefined
      readonly value?: string | undefined
      readonly options?: readonly SelectOption[] | undefined
      readonly placeholder?: string | undefined
      readonly hint?: string | undefined
      readonly error?: string | undefined
      readonly required?: boolean | undefined
      readonly disabled?: boolean | undefined
      readonly native?: boolean | undefined
    }
    'st-share': Base & {
      readonly value?: ShareVisibility | '' | undefined
      readonly choices?: readonly ShareChoice[] | undefined
      readonly url?: string | undefined
      readonly name?: string | undefined
      readonly disabled?: boolean | undefined
      readonly 'link-value'?: ShareVisibility | undefined
      readonly legend?: string | undefined
      readonly 'url-label'?: string | undefined
      readonly 'copy-label'?: string | undefined
      readonly 'copy-text'?: string | undefined
      readonly 'copied-text'?: string | undefined
      readonly 'copy-failed'?: string | undefined
      readonly writeText?: ((text: string) => Promise<void>) | undefined
      readonly 'onst-change'?: (event: StShareChangeEvent) => void
    }
    'st-sheet-columns': Base
    'st-sheet': Base & {
      readonly 'rail-label'?: string | undefined
    }
    'st-sign-in': Base & {
      readonly view?: SignInView | undefined
      readonly methods?: string | undefined
      readonly site?: string | undefined
      /** Whose account this is, where it is not this site's own: `Kith.town`. */
      readonly account?: string | undefined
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
    'st-stack': Base & {
      readonly gap?: Space | undefined
      readonly align?: 'start' | 'center' | 'end' | undefined
    }
    'st-stat-block': Base & {
      readonly stats?: readonly Stat[] | undefined
      readonly label?: string | undefined
      readonly inline?: boolean | undefined
    }
    'st-stat-row': Base & {
      readonly label?: string | undefined
      readonly tiles?: boolean | undefined
    }
    'st-state': Base & {
      readonly kind?: StateKind | undefined
      /** An empty heading draws none: the site titles the state itself. */
      readonly heading?: string | undefined
      readonly message?: string | undefined
      readonly compact?: boolean | undefined
    }
    'st-status': Base & {
      readonly tone?: StatusTone | undefined
    }
    'st-switch': Base & {
      readonly checked?: boolean | undefined
      readonly disabled?: boolean | undefined
      readonly name?: string | undefined
      readonly value?: string | undefined
    }
    'st-tab-list': Base & {
      readonly label?: string | undefined
    }
    'st-tab-panel': Base & {
      readonly label?: string | undefined
      readonly selected?: boolean | undefined
    }
    'st-tab': Base & {
      readonly selected?: boolean | undefined
    }
    'st-tabs': Base & {
      readonly selected?: number | undefined
      readonly label?: string | undefined
      readonly 'onst-change'?: (event: StTabsChangeEvent) => void
    }
    'st-theme-toggle': Base & {
      readonly 'storage-key'?: string | undefined
      readonly fallback?: ThemeChoice | undefined
      readonly 'light-color'?: string | undefined
      readonly 'dark-color'?: string | undefined
      readonly 'onst-theme'?: (event: StThemeEvent) => void
    }
    'st-tip-jar': Base & {
      readonly href?: string | undefined
      readonly label?: string | undefined
      readonly target?: string | undefined
    }
    'st-toaster': Base & {
      readonly 'close-label'?: string | undefined
      readonly position?: ToasterPosition | undefined
      readonly icons?: ToasterIcons | undefined
      readonly label?: string | undefined
    }
    'st-tooltip': Base & {
      readonly text?: string | undefined
      readonly placement?: 'top' | 'bottom' | undefined
      readonly delay?: number | undefined
    }
    'st-track': Base & {
      readonly value?: number | undefined
      readonly max?: number | undefined
      readonly label?: string | undefined
      readonly 'value-text'?: string | undefined
      readonly shape?: TrackShape | undefined
      readonly editable?: boolean | undefined
      readonly 'onst-change'?: (event: StCountChangeEvent) => void
    }
    'st-visibility': Base & {
      readonly audience?: VisibilityAudience | undefined
    }
  }
}
