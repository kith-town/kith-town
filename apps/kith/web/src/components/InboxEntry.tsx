import type { ReactNode } from 'react'
import type { InboxItem } from '../inbox.ts'

/**
 * A refusal, shown at the foot of the screen: the inbox is read again after it (it may have
 * been answered elsewhere), and the item may leave with any words beside it.
 */
export const refused = (error: Error): ReactNode => (
  <span className="inbox-error">{error.message}</span>
)

/** An item's own box, under its heading (`headingOf`). */
export type Shell = (detail: ReactNode, actions?: ReactNode, below?: ReactNode) => ReactNode
type Of<K extends InboxItem['kind']> = Extract<InboxItem, { kind: K }>
export interface EntryProps<K extends InboxItem['kind']> {
  item: Of<K>
  shell: Shell
  onDone: (words: ReactNode) => void
}
