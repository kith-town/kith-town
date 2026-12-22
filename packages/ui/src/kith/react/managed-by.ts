// <ManagedBy>: <st-managed-by> for React. Props are the element's properties; see ../managed-by.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import '../managed-by'

export interface ManagedByProps {
  readonly name?: string | undefined
  readonly href?: string | undefined
  readonly target?: string | undefined
}

export const ManagedBy: Wrapper<ManagedByProps> = wrap<ManagedByProps>('st-managed-by')
