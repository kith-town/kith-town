// <Safety>: <st-safety> for React. Props are the element's properties; see ../safety.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { SafetySend } from '../safety'
import '../safety'

export type { SafetySend } from '../safety'

export interface SafetyProps {
  /** Makes a change, or with none reads, and answers how it is now. */
  readonly send?: SafetySend | undefined
  readonly xCard?: boolean | undefined
  readonly runner?: string | undefined
  readonly runs?: boolean | undefined
}

export const Safety: Wrapper<SafetyProps> = wrap<SafetyProps>('st-safety')
