// <State>: <st-state> for React. Props are the element's properties; see ../state.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { StateKind } from '../state'
import '../state'

export type { StateKind } from '../state'

export interface StateProps {
  readonly kind?: StateKind | undefined
  /** An empty heading draws none: the site titles the state itself. */
  readonly heading?: string | undefined
  readonly message?: string | undefined
  readonly compact?: boolean | undefined
  /** A line at the start of its section, for one that is empty in a full page. */
  readonly line?: boolean | undefined
}

export const State: Wrapper<StateProps> = wrap<StateProps>('st-state')
