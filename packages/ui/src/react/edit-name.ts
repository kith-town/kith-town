// <EditName>: <st-edit-name> for React. Props are the element's properties; see ../edit-name.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { StRenameEvent } from '../edit-name'
import '../edit-name'

export type { StRenameEvent } from '../edit-name'

export interface EditNameProps {
  readonly value?: string | undefined
  readonly label?: string | undefined
  readonly editLabel?: string | undefined
  readonly placeholder?: string | undefined
  readonly maxLength?: number | undefined
  readonly editable?: boolean | undefined
  readonly busy?: boolean | undefined
  readonly error?: string | undefined
  /** The new name; cancel it to save first, then set `value` or `error`. */
  readonly onStRename?: ((event: StRenameEvent) => void) | undefined
}

export const EditName: Wrapper<EditNameProps> = wrap<EditNameProps>('st-edit-name', {
  onStRename: 'st-rename'
})
