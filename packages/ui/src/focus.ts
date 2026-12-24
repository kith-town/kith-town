// Where the keyboard goes when the control it pressed is no longer there: a row
// taken away, a message closed, a page changed in place. Left alone, the
// browser drops it at the top of the page.
//
//   keepPlace(event.currentTarget)   // before the row it stands in goes
//   const stop = markPlace(place => { raisedBy = place })   // as a message with Undo comes up
//   backTo(raisedBy, event)          // when that message goes
//   focusPage()                      // once a client router has changed the page
import { focusBack, isLost, waysBack } from './internal/refocus'

/** Runs `then` once what changed is drawn: a kit element takes a frame more to settle. */
const drawn = (then: () => void): void => {
  requestAnimationFrame(() => requestAnimationFrame(then))
}

/** Puts focus on words that are no control (a heading), for want of anything to press. */
export function focusWords(words: HTMLElement | null | undefined): void {
  if (!words) return
  if (!words.hasAttribute('tabindex')) words.tabIndex = -1
  words.focus({ preventScroll: true })
}

/** Focus on the page's name, if a change of page took away what had it. */
export function focusPage(): void {
  drawn(() => {
    if (isLost()) focusWords(document.querySelector<HTMLElement>('main h1'))
  })
}

/**
 * Before the row `from` stands in is taken away: focus goes to the row that
 * comes into its place, on the control `inRow` names, or once the list is empty
 * to the heading over it. It does nothing if focus went somewhere else.
 */
export function keepPlace(from: Element | null, inRow = 'st-button, button, a[href]'): void {
  const row = from?.closest('li, tr, article')
  const list = row?.parentElement
  if (!row || !list) return
  const at = [...list.children].indexOf(row)
  const part = list.closest('section, article, main')
  drawn(() => {
    if (!isLost()) return
    const rows = list.isConnected ? [...list.children] : []
    const next = rows[at] ?? rows.at(-1)
    focusBack([...(next?.querySelectorAll<HTMLElement>(inRow) ?? [])])
    if (isLost()) focusWords(part?.querySelector<HTMLElement>('h1, h2, h3'))
  })
}

/** Where focus is, and where to go if that place has gone by then. */
export type Place = readonly HTMLElement[]

/** Tells `keep` where focus is once the page has settled, to give it back later. Returns a stop. */
export function markPlace(keep: (place: Place) => void): () => void {
  let live = true
  drawn(() => {
    if (live) keep(isLost() ? [] : waysBack(document.activeElement))
  })
  return () => {
    live = false
  }
}

/**
 * Gives focus back to a marked place, or to the page's name, after `press`
 * closed what held it. Only for the keyboard: a pointer's press (one with a
 * `detail`) needs no such thing.
 */
export function backTo(place: Place, press: { readonly detail: number }): void {
  if (press.detail !== 0) return
  drawn(() => {
    focusBack(place)
    if (isLost()) focusWords(document.querySelector<HTMLElement>('main h1'))
  })
}

/**
 * A button with nothing left to do keeps the focus that pressed it there: it
 * says it is off and does nothing, where `disabled` would drop the keyboard's
 * place. Its props, for React: `<button {...pressable(full, add)}>`.
 */
export function pressable(
  off: boolean,
  press: () => void
): { readonly 'aria-disabled': true | undefined; readonly onClick: () => void } {
  return {
    'aria-disabled': off || undefined,
    onClick: () => {
      if (!off) press()
    }
  }
}
