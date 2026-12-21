// <Page>: <st-page> for React. Props are the element's properties; see ../page.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { PageWidth } from '../page'
import '../page'

export type { PageWidth } from '../page'

export interface PageProps {
  readonly width?: PageWidth | undefined
  readonly native?: boolean | undefined
}

export const Page: Wrapper<PageProps> = wrap<PageProps>('st-page')
