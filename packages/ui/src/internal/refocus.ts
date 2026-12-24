// Where focus goes back to when what had it can no longer take it: a menu's
// row once the menu has closed, a button in a panel that has folded. Not a
// public entry.
import { deepActive } from './modal'

const PRESS = 'button, [role="button"], a[href]'

/** The element whose shadow root or children hold `element`. */
function above(element: Element): Element | null {
  if (element.parentElement !== null) return element.parentElement
  const root = element.getRootNode()
  return root instanceof ShadowRoot ? root.host : null
}

/** The button that opens `box`, a menu or panel around the focus, if it is one. */
function openerOf(box: Element): HTMLElement | null {
  if (box.localName === 'st-account-menu' || box.localName === 'st-popover') {
    const slotted = box.querySelector<HTMLElement>(':scope > [slot="trigger"]')
    if (slotted === null) return box.shadowRoot?.querySelector<HTMLElement>('.control') ?? null
    return slotted.matches(PRESS) ? slotted : (slotted.querySelector<HTMLElement>(PRESS) ?? slotted)
  }
  if (box.localName === 'details') return box.querySelector<HTMLElement>(':scope > summary')
  if (box.id === '') return null
  const root = box.getRootNode()
  if (!(root instanceof Document || root instanceof ShadowRoot)) return null
  const id = CSS.escape(box.id)
  // Only what opens it: a tab names its panel too, and always stays.
  return root.querySelector<HTMLElement>(
    `[aria-expanded][aria-controls~="${id}"], [popovertarget="${id}"]`
  )
}

/** `element`, then the button of each menu or panel around it, nearest first. Read while they stand. */
export function waysBack(element: Element | null): readonly HTMLElement[] {
  if (!(element instanceof HTMLElement) || element === document.body) return []
  const ways: HTMLElement[] = [element]
  for (let at = above(element); at !== null; at = above(at)) {
    const opener = openerOf(at)
    if (opener !== null && !ways.includes(opener)) ways.push(opener)
  }
  return ways
}

/** Whether nothing on the page has focus. */
export function isLost(): boolean {
  const active = deepActive()
  return active === null || active === document.body || active === document.documentElement
}

/** Gives a lost focus to the first of `ways` that takes it. */
export function focusBack(ways: readonly HTMLElement[]): void {
  for (const way of ways) {
    if (!isLost()) return
    if (way.isConnected) way.focus()
  }
}
