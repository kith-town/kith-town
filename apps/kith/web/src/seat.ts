import type { Person } from './api.ts'

/** One seat at a table: the person (when signed in) and who they play. */
export interface Seat {
  person: Person | null
  character: string | null
  /** The character's sheet: the player's own link, or the words table's. */
  sheetUrl: string | null
  /** The viewer's own seat, whose character they can write. */
  mine: boolean
  /** Held by a signup while the campaign forms, not yet on its roster. */
  signup?: true
  /** On the viewer's own: the game site its character is from. */
  characterSite?: string
  role: 'gm' | 'player'
  state: 'in' | 'waitlisted'
}
