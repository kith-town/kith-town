// <DataTable>: <st-data-table> for React. Props are the element's properties; see ../data-table.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../data-table'

export interface DataTableProps {
  /** The table for a screen reader; without one its caption names it. */
  readonly label?: string | undefined
  /** On a phone, a card for each row. */
  readonly cards?: boolean | undefined
}

export const DataTable: Wrapper<DataTableProps> = wrap<DataTableProps>('st-data-table')
