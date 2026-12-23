// <Sheet>: <st-sheet> for React. Props are the element's properties; see ../sheet.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../sheet'

export interface SheetProps {
  readonly railLabel?: string | undefined
  readonly halves?: boolean | undefined
}

export const Sheet: Wrapper<SheetProps> = wrap<SheetProps>('st-sheet')
