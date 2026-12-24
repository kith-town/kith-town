// What <st-dialog> asks of an event or a <dialog>. Not a public entry.

/** What counts as a control that opened a dialog, whose own presses are its to answer. */
export const CONTROL: string =
  'button, a[href], input, select, summary, [role="button"], [aria-expanded], [aria-haspopup], st-button'

/** Whether a popover (or picker) is open inside `dialog`. */
export function hasOpenPopover(dialog: HTMLDialogElement | undefined): boolean {
  if (dialog === undefined) return false
  // Only popovers the browser closes on Escape (auto, hint); a manual one is the site's.
  return deepMatch(dialog, ':popover-open:is([popover=""], [popover="auto" i], [popover="hint" i])')
}

/** Whether anything in `root`, its open shadow roots included, matches `selector`. */
function deepMatch(root: Element | ShadowRoot, selector: string): boolean {
  try {
    if (root.querySelector(selector) !== null) return true
  } catch {
    return false
  }
  for (const element of root.querySelectorAll('*')) {
    if (element.shadowRoot !== null && deepMatch(element.shadowRoot, selector)) return true
  }
  return false
}

/** Whether `event` happened in an open <dialog> other than `own` (another contained one, a modal). */
export function inOtherDialog(event: Event, own: HTMLDialogElement): boolean {
  return event
    .composedPath()
    .some(node => node instanceof HTMLDialogElement && node !== own && node.open)
}

/** Whether `dialog` is open as a modal (`:modal`; false where the browser cannot say). */
export function isModal(dialog: HTMLDialogElement): boolean {
  try {
    return dialog.matches(':modal')
  } catch {
    return false
  }
}

/** Whether `event` happened on the page's toaster, which an open dialog leaves alone. */
export function onToaster(event: Event): boolean {
  return event
    .composedPath()
    .some(node => node instanceof Element && node.localName === 'st-toaster')
}

/**
 * The <dialog> is the target both for its backdrop and for its own padding or
 * scrollbar: a press is outside only when it lands beyond its box.
 */
export function outsideBox(dialog: HTMLDialogElement, event: MouseEvent): boolean {
  const box = dialog.getBoundingClientRect()
  const inside =
    event.clientX >= box.left &&
    event.clientX <= box.right &&
    event.clientY >= box.top &&
    event.clientY <= box.bottom
  return !inside || box.width === 0
}
