import type { ReactNode } from 'react'
import { Button, type ButtonVariant } from '@kithtown/ui/react/button'
import { usePressed } from './SendButton.tsx'

/**
 * A form's submit button, its one filled button: the kit's button, plus a hidden native one in front
 * of it. The kit's button is a custom element, which a browser doesn't count
 * as the form's default button, so without the native one Enter in a field
 * would stop submitting (or would submit while the button is disabled).
 * `sending` as on `SendButton`.
 */
export function SubmitButton({
  variant = 'primary',
  sending = false,
  disabled = false,
  children
}: {
  variant?: ButtonVariant
  sending?: boolean
  disabled?: boolean
  children: ReactNode
}) {
  const { mine, press } = usePressed(sending)
  return (
    <>
      <button
        type="submit"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        disabled={sending || disabled}
        // Enter in a field presses this one.
        onClick={press}
      />
      <Button
        variant={variant}
        type="submit"
        busy={mine}
        disabled={!mine && (sending || disabled)}
        onClick={press}
      >
        {children}
      </Button>
    </>
  )
}
