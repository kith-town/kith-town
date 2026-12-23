import { useEffect, useRef, type RefCallback, type RefObject } from 'react'

type Which = string | number | boolean | null

/**
 * A form or question that takes the place of the button that opened it. The
 * button goes, and the keyboard's place on the page with it, so opening puts it
 * in the first field (or on the question itself), and closing puts it back on
 * the button, unless it has gone somewhere else by then.
 */
export function useOpening(open: Which): {
  /** For the button that opens it; named where more than one does. */
  opener: (which?: Which) => RefCallback<HTMLElement>
  /** For what opens. */
  // biome-ignore lint/suspicious/noExplicitAny: it goes on a form, a div or a list row alike
  opened: RefObject<any>
} {
  const openers = useRef(new Map<Which, HTMLElement | null>())
  const opened = useRef<HTMLElement | null>(null)
  const was = useRef(open)
  useEffect(() => {
    const before = was.current
    if (before === open) return
    was.current = open
    if (open !== null && open !== false) {
      const box = opened.current
      const first = box?.querySelector<HTMLElement>(
        ':is(input:not([type="hidden"]), textarea, select):not(:disabled)'
      )
      // A choice already made is where the keyboard belongs: Enter would send that one.
      const chosen = first?.matches('[type="radio"]')
        ? box?.querySelector<HTMLElement>('[type="radio"]:checked')
        : null
      if (box && !first) box.tabIndex = -1
      ;(chosen ?? first ?? box)?.focus()
    } else if (document.activeElement === null || document.activeElement === document.body) {
      const button = openers.current.get(before)
      // A kit button only just back has nothing to focus until it has drawn itself.
      void Promise.resolve(button && 'updateComplete' in button && button.updateComplete).then(() =>
        button?.focus()
      )
    }
  }, [open])
  return {
    opener:
      (which = true) =>
      element => {
        openers.current.set(which, element)
      },
    opened
  }
}
