// <Safety>: <st-safety> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../../internal/vue'
import type { VueWrapper } from '../../internal/vue'
import type { SafetySend } from '../safety'
import '../safety'

export type SafetyProps = {
  /** Makes a change, or with none reads, and answers how it is now. */
  readonly send?: SafetySend | undefined
  readonly xCard?: boolean | undefined
  readonly runner?: string | undefined
  readonly runs?: boolean | undefined
}

export const Safety: VueWrapper<SafetyProps> = wrapVue<SafetyProps>('StSafety', 'st-safety', [
  'send',
  'xCard',
  'runner',
  'runs'
])
