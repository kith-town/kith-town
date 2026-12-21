// <Page>: <st-page> for Vue. Props are the element's properties; listen with `@st-…`.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrapVue } from '../internal/vue'
import type { VueWrapper } from '../internal/vue'
import type { PageWidth } from '../page'
import '../page'

export type PageProps = {
  readonly width?: PageWidth | undefined
  readonly native?: boolean | undefined
}

export const Page: VueWrapper<PageProps> = wrapVue<PageProps>('StPage', 'st-page', [
  'width',
  'native'
])
