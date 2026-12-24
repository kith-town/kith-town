// Room for a bar that sticks to an edge of the window: the page's
// scroll-padding grows by its height, so a control the keyboard reaches is
// never scrolled underneath it (WCAG 2.4.11).
//
//   const stop = makeRoom(document.querySelector('.tray'), 'bottom')

/** Back to the top of a list that changed while its top was out of sight, under whatever is stuck there. */
export function showTop(list: Element): void {
  const padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
  if (list.getBoundingClientRect().top >= (Number.isNaN(padding) ? 0 : padding)) return
  list.scrollIntoView({ block: 'start' })
}

type Edge = 'top' | 'bottom'

const bars: Readonly<Record<Edge, Map<HTMLElement, number>>> = {
  top: new Map(),
  bottom: new Map()
}

/** What the page had written on <html> before the first bar, put back after the last. */
const before: Partial<Record<Edge, string>> = {}

function write(edge: Edge): void {
  const { style } = document.documentElement
  const property = edge === 'top' ? 'scrollPaddingTop' : 'scrollPaddingBottom'
  if (before[edge] !== undefined) style[property] = before[edge]
  if (bars[edge].size === 0) {
    delete before[edge]
    return
  }
  before[edge] ??= style[property]
  // On top of what the page's own rules keep free there, read again each time.
  const own = Number.parseFloat(getComputedStyle(document.documentElement)[property])
  const total = [...bars[edge].values()].reduce((sum, tall) => sum + tall, 0)
  style[property] = `${(Number.isNaN(own) ? 0 : own) + total}px`
}

/** Keeps room for `bar` at `edge` while it is drawn, whatever its height becomes. Returns a stop. */
export function makeRoom(bar: HTMLElement, edge: Edge): () => void {
  const measure = (): void => {
    bars[edge].set(bar, Math.ceil(bar.getBoundingClientRect().height))
    write(edge)
  }
  measure()
  // It answers with no height when the bar is hidden, too.
  const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
  sizes?.observe(bar)
  return () => {
    sizes?.disconnect()
    bars[edge].delete(bar)
    write(edge)
  }
}
