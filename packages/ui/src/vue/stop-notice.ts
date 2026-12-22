// <StopNotice>: <st-stop-notice> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../internal/vue'
import type { VueWrapper } from '../internal/vue'
import '../stop-notice'

export type StopNoticeProps = {
  /** The campaign's name, on a page about more than one. */
  readonly game?: string | undefined
  /** The site calls it the X Card. */
  readonly xCard?: boolean | undefined
  /** Who pressed it: only ever on the page of the campaign's GM. */
  readonly by?: string | undefined
  readonly mayLift?: boolean | undefined
  readonly busy?: boolean | undefined
  readonly error?: string | undefined
}

export const StopNotice: VueWrapper<StopNoticeProps> = wrapVue<StopNoticeProps>(
  'StStopNotice',
  'st-stop-notice',
  ['game', 'xCard', 'by', 'mayLift', 'busy', 'error']
)
