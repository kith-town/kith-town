// <Month>: <st-month> for React. Props are the element's properties; see ../month.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { StPickEvent } from '../month'
import '../month'

export type { StPickEvent } from '../month'

export interface MonthProps {
  readonly month?: string | undefined
  readonly today?: string | undefined
  readonly weekStart?: 0 | 1 | undefined
  readonly locale?: string | undefined
  readonly heading?: string | undefined
  /** On a phone, the day whose things the site lists. */
  readonly picked?: string | undefined
  readonly itemLabel?: string | undefined
  readonly itemsLabel?: string | undefined
  /** On a phone, a day was pressed. */
  readonly onStPick?: ((event: StPickEvent) => void) | undefined
}

export const Month: Wrapper<MonthProps> = wrap<MonthProps>('st-month', {
  onStPick: 'st-pick'
})
