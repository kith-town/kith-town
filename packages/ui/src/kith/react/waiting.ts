// <Waiting>: <st-waiting> for React. Props are the element's properties; see ../waiting.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { WaitingEdit } from '../waiting'
import '../waiting'

export type { WaitingEdit } from '../waiting'

export interface WaitingProps {
  readonly src?: string | undefined
  readonly account?: string | undefined
  readonly runner?: string | undefined
  readonly unseen?: ((edit: WaitingEdit) => boolean) | undefined
}

export const Waiting: Wrapper<WaitingProps> = wrap<WaitingProps>('st-waiting')
