// <Dialog>: <st-dialog> for React. Props are the element's properties; see ../dialog.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { StCloseEvent } from '../dialog'
import '../dialog'

export type { StCloseEvent } from '../dialog'

export interface DialogProps {
  readonly open?: boolean | undefined
  readonly heading?: string | undefined
  readonly size?: 'default' | 'wide' | undefined
  readonly closeLabel?: string | undefined
  readonly native?: boolean | undefined
  readonly alert?: boolean | undefined
  readonly contained?: boolean | undefined
  /** Once something in it is typed, a press outside does nothing and Escape asks first. */
  readonly guard?: boolean | undefined
  readonly initialFocus?: HTMLElement | null | undefined
  readonly returnFocus?: HTMLElement | null | undefined
  readonly onStClose?: ((event: StCloseEvent) => void) | undefined
}

export const Dialog: Wrapper<DialogProps> = wrap<DialogProps>('st-dialog', {
  onStClose: 'st-close'
})
