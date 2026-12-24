// <Button>: <st-button> for React. Props are the element's properties; see ../button.ts.
// Written by scripts/wrappers.ts from elements.json: edit those, never this file.
import { wrap } from '../internal/react'
import type { Wrapper } from '../internal/react'
import type { ButtonVariant } from '../button'
import '../button'

export type { ButtonVariant } from '../button'

export interface ButtonProps {
  readonly variant?: ButtonVariant | undefined
  readonly size?: 'md' | 'sm' | undefined
  readonly type?: 'button' | 'submit' | 'reset' | undefined
  readonly href?: string | undefined
  readonly target?: string | undefined
  readonly rel?: string | undefined
  readonly toggle?: boolean | undefined
  readonly pressed?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly busy?: boolean | undefined
  readonly label?: string | undefined
  /** Says whether what it opens is open; for a button that shows and hides something. */
  readonly expanded?: boolean | undefined
  /** The control is the native <button> or <a> passed as the child. */
  readonly native?: boolean | undefined
  readonly onClick?: ((event: MouseEvent) => void) | undefined
}

export const Button: Wrapper<ButtonProps> = wrap<ButtonProps>('st-button', {
  onClick: 'click'
})
