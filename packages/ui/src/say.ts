// say(): one line for a screen reader, for a change nothing else on the page
// announces ("Fear 5 of 12", "Bear added"). A page has one such line, so two
// changes never talk over each other: the last one is what is said.
import { isModal } from './internal/dialog-events'

const HIDDEN =
  'position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap'

/** Long enough for a new line to be known before it has words. */
const SETTLE_MS = 100

let line: HTMLElement | undefined
let waiting: ReturnType<typeof setTimeout> | undefined

/** Where a line can be heard while a modal is open: in the site's own <dialog>, or in the kit element that draws one. */
function frontModal(): Element | undefined {
  // The one with focus is in front; a drawn dialog is in its element's shadow root.
  const open = [
    ...document.querySelectorAll<Element>('dialog[open], st-dialog, st-confirm, st-save-ask')
  ].flatMap((element): readonly Element[] => {
    if (element instanceof HTMLDialogElement) return isModal(element) ? [element] : []
    const drawn =
      element.shadowRoot?.querySelector('dialog') ??
      element.shadowRoot?.querySelector('st-dialog')?.shadowRoot?.querySelector('dialog')
    return drawn?.open ? [element] : []
  })
  return open.find(element => element.contains(document.activeElement)) ?? open.at(-1)
}

/** Says `text` once, politely. The same words twice are said twice. */
export function say(text: string): void {
  if (typeof document === 'undefined') return
  // In an open modal: everything outside one is silent.
  const home = frontModal() ?? document.body
  if (line === undefined || !line.isConnected || line.parentNode !== home) {
    line?.remove()
    line = document.createElement('div')
    line.style.cssText = HIDDEN
    line.setAttribute('role', 'status')
    line.dataset.stSay = ''
    home.append(line)
  }
  const at = line
  at.textContent = ''
  clearTimeout(waiting)
  waiting = setTimeout(() => {
    at.textContent = text
  }, SETTLE_MS)
}
