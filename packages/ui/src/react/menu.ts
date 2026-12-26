// <Menu>: <st-menu> for React. Props are the element's properties; see ../menu.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import '../menu'

export interface MenuProps {
  readonly open?: boolean | undefined
  /** The button's accessible name, begun with its words. */
  readonly label?: string | undefined
  /** What the button shows; "More". */
  readonly words?: string | undefined
  /** A menu of the site's own trigger (slot `trigger`) and `role="menuitem"` rows. */
  readonly native?: boolean | undefined
  /** Which edge of the button the list lines up with; `end`. */
  readonly align?: 'start' | 'center' | 'end' | undefined
  /** The gap between the button and the list, in pixels; 4. */
  readonly offset?: number | undefined
  /** The person opened or closed it. */
  readonly onStToggle?: ((event: CustomEvent<{ readonly open: boolean }>) => void) | undefined
}

export const Menu: Wrapper<MenuProps> = wrap<MenuProps>('st-menu', {
  onStToggle: 'st-toggle'
})
