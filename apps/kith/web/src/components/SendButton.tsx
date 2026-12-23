import { useEffect, useId, useMemo, type ComponentProps } from 'react'
import { Button } from '@kithtown/ui/react/button'

/** The one button pressed last: a click sets it, and whatever it starts reads it. */
let pressed: string | undefined
// Asked first, and they said no: the next send is something else's.
document.addEventListener(
  'st-cancel',
  () => {
    pressed = undefined
  },
  true
)

/**
 * Whether what is being sent came from this button, and the click that says so.
 * Several buttons can share one send: the pressed one shows it is working, and
 * the rest wait switched off.
 */
export function usePressed(sending: boolean): { mine: boolean; press: () => void } {
  const id = useId()
  const mine = useMemo(() => sending && pressed === id, [sending, id])
  // Over, however it went: a send begun by a picker or a list isn't this button's.
  useEffect(() => {
    if (!mine) return
    return () => {
      if (pressed === id) pressed = undefined
    }
  }, [mine, id])
  return {
    mine,
    press: () => {
      pressed = id
    }
  }
}

/**
 * The kit's button for something that takes a moment. While it is being sent the
 * pressed button is busy, never switched off: switching it off would drop the
 * keyboard's place on the page, and a screen reader would say nothing.
 */
export function SendButton({
  sending,
  disabled = false,
  onClick,
  ...rest
}: ComponentProps<typeof Button> & { sending: boolean }) {
  const { mine, press } = usePressed(sending)
  return (
    <Button
      {...rest}
      busy={mine}
      disabled={!mine && (sending || disabled)}
      onClick={event => {
        press()
        onClick?.(event)
      }}
    />
  )
}
