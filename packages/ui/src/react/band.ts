// <Band>: <st-band> for React. Props are the element's properties; see ../band.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { BandTone } from '../band'
import '../band'

export type { BandTone } from '../band'

export interface BandProps {
  readonly tone?: BandTone | undefined
}

export const Band: Wrapper<BandProps> = wrap<BandProps>('st-band')
