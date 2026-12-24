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
}

export const Menu: Wrapper<MenuProps> = wrap<MenuProps>('st-menu')
