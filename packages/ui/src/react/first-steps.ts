// <FirstSteps>: <st-first-steps> for React. Props are the element's properties; see ../first-steps.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { FirstStep, StStepEvent } from '../first-steps'
import '../first-steps'

export type { FirstStep, StStepEvent } from '../first-steps'

export interface FirstStepsProps {
  readonly heading?: string | undefined
  readonly steps?: readonly FirstStep[] | undefined
  readonly doneLabel?: string | undefined
  /** A step without an `href` was pressed. */
  readonly onStStep?: ((event: StStepEvent) => void) | undefined
}

export const FirstSteps: Wrapper<FirstStepsProps> = wrap<FirstStepsProps>('st-first-steps', {
  onStStep: 'st-step'
})
