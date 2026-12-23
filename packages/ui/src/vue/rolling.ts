// <Rolling>: <st-rolling> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../internal/vue'
import type { VueWrapper } from '../internal/vue'
import '../rolling'

export type RollingProps = {
  readonly label?: string | undefined
}

export const Rolling: VueWrapper<RollingProps> = wrapVue<RollingProps>('StRolling', 'st-rolling', [
  'label'
])
