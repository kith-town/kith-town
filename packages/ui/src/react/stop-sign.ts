// <StopSign>: <st-stop-sign> for React. Props are the element's properties; see ../stop-sign.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { StopSignGame, StStopEvent } from '../stop-sign'
import '../stop-sign'

export type { StopSignGame, StStopEvent } from '../stop-sign'

export interface StopSignProps {
  readonly game?: string | undefined
  /** The site calls it the X Card, and it is drawn as one. */
  readonly xCard?: boolean | undefined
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
  readonly onStStop?: ((event: StStopEvent) => void) | undefined
}

export const StopSign: Wrapper<StopSignProps> = wrap<StopSignProps>('st-stop-sign', {
  onStStop: 'st-stop'
})
