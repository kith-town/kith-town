// <GmEdits>: <st-gm-edits> for React. Props are the element's properties; see ../gm-edits.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../gm-edits'

export interface GmEditsProps {
  readonly changes?: readonly string[] | undefined
  readonly runner?: string | undefined
  readonly locale?: string | undefined
  readonly onStSee?: ((event: CustomEvent<null>) => void) | undefined
  readonly onStSeen?: ((event: CustomEvent<null>) => void) | undefined
}

export const GmEdits: Wrapper<GmEditsProps> = wrap<GmEditsProps>('st-gm-edits', {
  onStSee: 'st-see',
  onStSeen: 'st-seen'
})
