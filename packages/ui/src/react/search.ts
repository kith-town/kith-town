// <Search>: <st-search> for React. Props are the element's properties; see ../search.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type {
  SearchResult,
  StOptionEvent,
  StSearchEvent,
  StSelectEvent,
  StSubmitEvent
} from '../search'
import '../search'

export type {
  SearchResult,
  StOptionEvent,
  StSearchEvent,
  StSelectEvent,
  StSubmitEvent
} from '../search'

export interface SearchProps {
  readonly label?: string | undefined
  readonly placeholder?: string | undefined
  readonly query?: string | undefined
  readonly results?: readonly SearchResult[] | undefined
  /** Shown before anything is typed: the lookups people make most. */
  readonly starters?: readonly SearchResult[] | undefined
  /** Over the starters. */
  readonly startersLabel?: string | undefined
  readonly filter?: boolean | undefined
  readonly autoactive?: boolean | undefined
  /** The children are the field and the list; the element drives them. */
  readonly own?: boolean | undefined
  readonly variant?: 'inline' | 'hero' | undefined
  readonly emptyLabel?: string | undefined
  readonly onStSearch?: ((event: StSearchEvent) => void) | undefined
  readonly onStSelect?: ((event: StSelectEvent) => void) | undefined
  readonly onStSubmit?: ((event: StSubmitEvent) => void) | undefined
  readonly onStOption?: ((event: StOptionEvent) => void) | undefined
}

export const Search: Wrapper<SearchProps> = wrap<SearchProps>('st-search', {
  onStSearch: 'st-search',
  onStSelect: 'st-select',
  onStSubmit: 'st-submit',
  onStOption: 'st-option'
})
