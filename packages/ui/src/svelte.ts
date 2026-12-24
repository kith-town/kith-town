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
import type { ConfirmFirst } from './confirm'
import type { StCloseEvent, StBackEvent } from './dialog'
import type { DiscordReplySample } from './discord-reply'
import type { FieldType } from './field'
import type { StampVariant } from './jrvs-works-stamp'
import type { SaveState } from './save-bar'
import type { StInstallEvent } from './install-prompt'
import type { StPickEvent } from './month'
import type { NoteTone } from './note'
import type { BandTone } from './band'
import type { PageWidth } from './page'
import type { StToggleEvent } from './popover'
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
import type { FirstStep, StStepEvent } from './first-steps'
import type { StRenameEvent } from './edit-name'
import type { StateKind } from './state'
import type { StatusTone } from './status'
import type { StopSignGame, StStopEvent } from './stop-sign'
import type { StTabsChangeEvent } from './tabs'
import type { ThemeChoice, StThemeEvent } from './theme-toggle'
import type { ToasterIcons, ToasterPosition } from './toaster'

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
      /** Says whether what it opens is open; for a button that shows and hides something. */
      readonly expanded?: boolean | undefined
      /** The control is the native <button> or <a> passed as the child. */
      readonly native?: boolean | undefined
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
    'st-confirm': Base & {
      readonly open?: boolean | undefined
      readonly heading?: string | undefined
      readonly message?: string | undefined
      /** What goes for good, in one line. */
      readonly gone?: string | undefined
      /** What stays, on the line under it. */
      readonly kept?: string | undefined
      readonly 'confirm-label'?: string | undefined
      readonly 'cancel-label'?: string | undefined
      readonly danger?: boolean | undefined
      /** Something to do before answering, as a quiet button under the message. */
      readonly first?: ConfirmFirst | undefined
      readonly 'onst-confirm'?: (event: CustomEvent<null>) => void
      readonly 'onst-cancel'?: (event: CustomEvent<null>) => void
    }
    'st-data-table': Base & {
      /** The table for a screen reader; without one its caption names it. */
      readonly label?: string | undefined
      /** On a phone, a card for each row. */
      readonly cards?: boolean | undefined
    }
    'st-dialog': Base & {
      readonly open?: boolean | undefined
      readonly heading?: string | undefined
      /** Under the heading: what it is for, in a line. */
      readonly about?: string | undefined
      /** The step before, by name: a button over the heading that fires `st-back`. */
      readonly back?: string | undefined
      readonly size?: 'default' | 'wide' | undefined
      readonly 'close-label'?: string | undefined
      readonly native?: boolean | undefined
      readonly alert?: boolean | undefined
      readonly contained?: boolean | undefined
      /** Once something in it is typed, a press outside does nothing and Escape asks first. */
      readonly guard?: boolean | undefined
      readonly initialFocus?: HTMLElement | null | undefined
      readonly returnFocus?: HTMLElement | null | undefined
      readonly 'onst-close'?: (event: StCloseEvent) => void
      readonly 'onst-back'?: (event: StBackEvent) => void
    }
    'st-discord-reply': Base & {
      readonly reply?: DiscordReplySample | undefined
      readonly label?: string | undefined
      readonly author?: string | undefined
      readonly avatar?: string | undefined
      readonly tag?: string | undefined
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
    'st-inbox-item': Base & {
      readonly heading?: string | undefined
      readonly time?: string | undefined
      readonly datetime?: string | undefined
      /** For what can wait: a plain row, not a card. */
      readonly quiet?: boolean | undefined
    }
    'st-save-bar': Base & {
      readonly state?: SaveState | undefined
      /** In place of the state's own words. */
      readonly message?: string | undefined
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
    'st-month': Base & {
      readonly month?: string | undefined
      readonly today?: string | undefined
      readonly 'week-start'?: 0 | 1 | undefined
      readonly locale?: string | undefined
      readonly heading?: string | undefined
      /** On a phone, the day whose things the site lists. */
      readonly picked?: string | undefined
      readonly 'item-label'?: string | undefined
      readonly 'items-label'?: string | undefined
      /** On a phone, a day was pressed. */
      readonly 'onst-pick'?: (event: StPickEvent) => void
    }
    'st-note': Base & {
      readonly tone?: NoteTone | undefined
      readonly heading?: string | undefined
      readonly inline?: boolean | undefined
      readonly href?: string | undefined
    }
    'st-offline': Base & {
      /** Whether the line shows. The browser says so and the element sets it. */
      readonly offline?: boolean | undefined
      /** The browser went offline or came back. */
      readonly 'onst-connection'?: (event: CustomEvent<{ readonly online: boolean }>) => void
    }
    'st-band': Base & {
      readonly tone?: BandTone | undefined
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
    'st-menu': Base & {
      readonly open?: boolean | undefined
      /** The button's accessible name, begun with its words. */
      readonly label?: string | undefined
      /** What the button shows; "More". */
      readonly words?: string | undefined
    }
    'st-prose': Base
    'st-radio': Base & {
      readonly native?: boolean | undefined
    }
    'st-rolling': Base & {
      readonly label?: string | undefined
    }
    'st-search': Base & {
      readonly label?: string | undefined
      readonly placeholder?: string | undefined
      readonly query?: string | undefined
      readonly results?: readonly SearchResult[] | undefined
      /** Shown before anything is typed: the lookups people make most. */
      readonly starters?: readonly SearchResult[] | undefined
      /** Over the starters. */
      readonly 'starters-label'?: string | undefined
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
    'st-sheet': Base & {
      readonly 'rail-label'?: string | undefined
      readonly halves?: boolean | undefined
    }
    'st-split': Base & {
      readonly 'side-label'?: string | undefined
      readonly 'side-waits'?: boolean | undefined
    }
    'st-first-steps': Base & {
      readonly heading?: string | undefined
      readonly steps?: readonly FirstStep[] | undefined
      readonly 'done-label'?: string | undefined
      /** A step without an `href` was pressed. */
      readonly 'onst-step'?: (event: StStepEvent) => void
    }
    'st-edit-name': Base & {
      readonly value?: string | undefined
      readonly label?: string | undefined
      readonly 'edit-label'?: string | undefined
      readonly placeholder?: string | undefined
      readonly 'max-length'?: number | undefined
      readonly editable?: boolean | undefined
      readonly busy?: boolean | undefined
      readonly error?: string | undefined
      /** The new name; cancel it to save first, then set `value` or `error`. */
      readonly 'onst-rename'?: (event: StRenameEvent) => void
    }
    'st-state': Base & {
      readonly kind?: StateKind | undefined
      /** An empty heading draws none: the site titles the state itself. */
      readonly heading?: string | undefined
      readonly message?: string | undefined
      readonly compact?: boolean | undefined
      /** A line at the start of its section, for one that is empty in a full page. */
      readonly line?: boolean | undefined
    }
    'st-ghost': Base & {
      /** How many lines of text it stands for. */
      readonly lines?: number | undefined
      /** A taller bar first, where a heading will be. */
      readonly heading?: boolean | undefined
      /** One block, --st-ghost-width by --st-ghost-height. */
      readonly box?: boolean | undefined
      /** What a screen reader hears; empty says nothing. */
      readonly label?: string | undefined
    }
    'st-status': Base & {
      readonly tone?: StatusTone | undefined
    }
    'st-stop-notice': Base & {
      /** The campaign's name, on a page about more than one. */
      readonly game?: string | undefined
      /** The site calls it the X Card. */
      readonly 'x-card'?: boolean | undefined
      /** Who pressed it: only ever on the page of the campaign's GM. */
      readonly by?: string | undefined
      readonly 'may-lift'?: boolean | undefined
      /** A red band across the page, for the place under its header. */
      readonly band?: boolean | undefined
      readonly busy?: boolean | undefined
      readonly error?: string | undefined
      readonly 'onst-resume'?: (event: CustomEvent<null>) => void
    }
    'st-stop-sign': Base & {
      readonly game?: string | undefined
      /** The site calls it the X Card, and it is drawn as one. */
      readonly 'x-card'?: boolean | undefined
      /** For a page about somebody in more than one campaign: the question asks which. */
      readonly games?: readonly StopSignGame[] | undefined
      /** On a phone or tablet it stands in a strip of its own along the window's foot. */
      readonly strip?: boolean | undefined
      /** The reader runs the campaign: there is no GM to be told. */
      readonly runs?: boolean | undefined
      /** What the game calls whoever runs it. Default "GM". */
      readonly runner?: string | undefined
      /** Why a press can't be sent now, and what to do instead. */
      readonly unavailable?: string | undefined
      readonly busy?: boolean | undefined
      readonly 'onst-stop'?: (event: StStopEvent) => void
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
  }
}
