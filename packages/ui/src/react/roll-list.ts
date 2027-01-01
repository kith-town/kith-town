// <RollList>: <st-roll-list> for React. Props are the element's properties; see ../roll-list.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { RollAction, RollRow } from '../roll-list'
import '../roll-list'

export type { RollAction, RollRow } from '../roll-list'

export interface RollListProps {
  readonly rolls?: readonly RollRow[] | undefined
  readonly runner?: string | undefined
  readonly more?: boolean | undefined
  readonly busy?: boolean | undefined
  readonly level?: number | undefined
  readonly locale?: string | undefined
  readonly onStMore?: ((event: CustomEvent<null>) => void) | undefined
  readonly onStRollAction?: ((event: CustomEvent<RollAction>) => void) | undefined
}

export const RollList: Wrapper<RollListProps> = wrap<RollListProps>('st-roll-list', {
  onStMore: 'st-more',
  onStRollAction: 'st-roll-action'
})
