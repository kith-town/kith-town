// <Sheet>: <st-sheet> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../internal/vue'
import type { VueWrapper } from '../internal/vue'
import '../sheet'

export type SheetProps = {
  readonly railLabel?: string | undefined
  readonly halves?: boolean | undefined
}

export const Sheet: VueWrapper<SheetProps> = wrapVue<SheetProps>('StSheet', 'st-sheet', [
  'railLabel',
  'halves'
])
