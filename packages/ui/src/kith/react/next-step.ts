// <NextStep>: <st-next-step> for React. Props are the element's properties; see ../next-step.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { StJoinEvent } from '../next-step'
import '../next-step'

export type { StJoinEvent } from '../next-step'

export interface NextStepProps {
  readonly start?: string | undefined
  readonly join?: string | undefined
  readonly invite?: string | undefined
  readonly level?: number | undefined
  readonly onStJoin?: ((event: StJoinEvent) => void) | undefined
  readonly onStSolo?: ((event: Event) => void) | undefined
}

export const NextStep: Wrapper<NextStepProps> = wrap<NextStepProps>('st-next-step', {
  onStJoin: 'st-join',
  onStSolo: 'st-solo'
})
