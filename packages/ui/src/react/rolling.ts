// <Rolling>: <st-rolling> for React. Props are the element's properties; see ../rolling.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../rolling'

export interface RollingProps {
  readonly label?: string | undefined
}

export const Rolling: Wrapper<RollingProps> = wrap<RollingProps>('st-rolling')
