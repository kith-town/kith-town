// <StopNotice>: <st-stop-notice> for React. Props are the element's properties; see ../stop-notice.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../stop-notice'

export interface StopNoticeProps {
  /** The campaign's name, on a page about more than one. */
  readonly game?: string | undefined
  /** The site calls it the X Card. */
  readonly xCard?: boolean | undefined
  /** Who pressed it: only ever on the page of the campaign's GM. */
  readonly by?: string | undefined
  readonly mayLift?: boolean | undefined
  /** A red band across the page, for the place under its header. */
  readonly band?: boolean | undefined
  readonly busy?: boolean | undefined
  readonly error?: string | undefined
  readonly onStResume?: ((event: CustomEvent<null>) => void) | undefined
}

export const StopNotice: Wrapper<StopNoticeProps> = wrap<StopNoticeProps>('st-stop-notice', {
  onStResume: 'st-resume'
})
