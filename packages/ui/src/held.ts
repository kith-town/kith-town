// A page's parts land together, and none is held longer than four seconds, so
// nothing comes in late and pushes the rest down. No framework in it: `tell`
// gets what the element the parts are in wears as `data-waiting`, which
// `@kithtown/ui/held.css` draws. In React, `useHeldWhile` (`@kithtown/ui/react/held`).
//
//   const wait = hold(state => { main.dataset.waiting = state })   // 'held' now, 'late' after four seconds
//   wait.over()                                                    // everything is in, or has failed

/** One slow answer holds a page no longer than this: then what is in shows. */
export const LONGEST_MS = 4000

/** `held`: laid out but not seen, ghosts in its room. `late`: seen, with more to come. */
export type Waiting = 'held' | 'late'

export interface Hold {
  /** Every answer is in; a failed one counts. Safe to call twice. */
  readonly over: () => void
}

/** Holds a page's parts from now until `over`, telling each state it goes through. */
export function hold(
  tell: (state: Waiting | undefined) => void,
  longest: number = LONGEST_MS
): Hold {
  let open = true
  tell('held')
  const timer = setTimeout(() => tell('late'), longest)
  return {
    over() {
      if (!open) return
      open = false
      clearTimeout(timer)
      tell(undefined)
    }
  }
}
