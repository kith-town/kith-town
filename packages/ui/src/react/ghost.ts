// <Ghost>: <st-ghost> for React. Props are the element's properties; see ../ghost.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../ghost'

export interface GhostProps {
  /** How many lines of text it stands for. */
  readonly lines?: number | undefined
  /** A taller bar first, where a heading will be. */
  readonly heading?: boolean | undefined
  /** One block, --st-ghost-width by --st-ghost-height. */
  readonly box?: boolean | undefined
  /** What a screen reader hears; empty says nothing. */
  readonly label?: string | undefined
}

export const Ghost: Wrapper<GhostProps> = wrap<GhostProps>('st-ghost')
