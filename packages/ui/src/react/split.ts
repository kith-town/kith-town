// <Split>: <st-split> for React. Props are the element's properties; see ../split.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../split'

export interface SplitProps {
  readonly sideLabel?: string | undefined
  readonly sideWaits?: boolean | undefined
}

export const Split: Wrapper<SplitProps> = wrap<SplitProps>('st-split')
