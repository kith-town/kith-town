// <SaveBar>: <st-save-bar> for React. Props are the element's properties; see ../save-bar.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { SaveState } from '../save-bar'
import '../save-bar'

export type { SaveState } from '../save-bar'

export interface SaveBarProps {
  readonly state?: SaveState | undefined
  /** In place of the state's own words. */
  readonly message?: string | undefined
}

export const SaveBar: Wrapper<SaveBarProps> = wrap<SaveBarProps>('st-save-bar')
