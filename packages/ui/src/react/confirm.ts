// <Confirm>: <st-confirm> for React. Props are the element's properties; see ../confirm.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { ConfirmFirst } from '../confirm'
import '../confirm'

export type { ConfirmFirst } from '../confirm'

export interface ConfirmProps {
  readonly open?: boolean | undefined
  readonly heading?: string | undefined
  readonly message?: string | undefined
  /** What goes for good, in one line. */
  readonly gone?: string | undefined
  /** What stays, on the line under it. */
  readonly kept?: string | undefined
  readonly confirmLabel?: string | undefined
  readonly cancelLabel?: string | undefined
  readonly danger?: boolean | undefined
  /** Something to do before answering, as a quiet button under the message. */
  readonly first?: ConfirmFirst | undefined
  readonly onStConfirm?: ((event: CustomEvent<null>) => void) | undefined
  readonly onStCancel?: ((event: CustomEvent<null>) => void) | undefined
}

export const Confirm: Wrapper<ConfirmProps> = wrap<ConfirmProps>('st-confirm', {
  onStConfirm: 'st-confirm',
  onStCancel: 'st-cancel'
})
