// <HandOver>: <st-hand-over> for React. Props are the element's properties; see ../hand-over.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../../internal/react'
import type { Wrapper } from '../../internal/react'
import type { HandOverPlayer } from '../hand-over'
import '../hand-over'

export type { HandOverPlayer } from '../hand-over'

export interface HandOverProps {
  readonly open?: boolean | undefined
  readonly campaign?: string | undefined
  readonly gm?: string | undefined
  readonly players?: readonly HandOverPlayer[] | undefined
  readonly goes?: string | undefined
  readonly stays?: string | undefined
  readonly busy?: boolean | undefined
  readonly error?: string | undefined
  readonly onStHandOver?: ((event: CustomEvent<HandOverPlayer>) => void) | undefined
  readonly onStCancel?: ((event: CustomEvent<null>) => void) | undefined
}

export const HandOver: Wrapper<HandOverProps> = wrap<HandOverProps>('st-hand-over', {
  onStHandOver: 'st-hand-over',
  onStCancel: 'st-cancel'
})
