// <AfterSession>: <st-after-session> for React. Props are the element's properties; see ../after-session.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { SessionAfter } from '../after-session'
import '../after-session'

export type { SessionAfter } from '../after-session'

export interface AfterSessionProps {
  readonly session?: SessionAfter | null | undefined
  readonly level?: number | undefined
}

export const AfterSession: Wrapper<AfterSessionProps> = wrap<AfterSessionProps>('st-after-session')
