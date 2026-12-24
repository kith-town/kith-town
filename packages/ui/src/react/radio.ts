// <Radio>: <st-radio> for React. Props are the element's properties; see ../radio.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../radio'

export interface RadioProps {
  readonly native?: boolean | undefined
}

export const Radio: Wrapper<RadioProps> = wrap<RadioProps>('st-radio')
