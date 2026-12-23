// <StopSign>: <st-stop-sign> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../internal/vue'
import type { VueWrapper } from '../internal/vue'
import type { StopSignGame } from '../stop-sign'
import '../stop-sign'

export type StopSignProps = {
  readonly game?: string | undefined
  /** The site calls it the X Card, and it is drawn as one. */
  readonly xCard?: boolean | undefined
  /** For a page about somebody in more than one campaign: the question asks which. */
  readonly games?: readonly StopSignGame[] | undefined
  /** The reader runs the campaign: there is no GM to be told. */
  readonly runs?: boolean | undefined
  /** The reader isn't on its roster: the question asks whether they are at the table now. */
  readonly visitor?: boolean | undefined
  /** What the game calls whoever runs it. Default "GM". */
  readonly runner?: string | undefined
  /** Why a press can't be sent now, and what to do instead. */
  readonly unavailable?: string | undefined
  readonly busy?: boolean | undefined
}

export const StopSign: VueWrapper<StopSignProps> = wrapVue<StopSignProps>(
  'StStopSign',
  'st-stop-sign',
  ['game', 'xCard', 'games', 'runs', 'visitor', 'runner', 'unavailable', 'busy']
)
