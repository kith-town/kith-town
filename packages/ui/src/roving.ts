// One Tab stop for a row of buttons that belong together (marks on a track,
// filter chips): Tab reaches the row once, and the arrow keys, Home and End
// move inside it. st-tabs and st-segmented do this themselves.
//
//   const stop = roving(document.querySelector('.marks'), 'button')

const STEPS: Readonly<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1
}

/** Keeps `row`'s `items` to one Tab stop, the ones added later included. Returns a stop. */
export function roving(row: HTMLElement, items = 'button, a[href]'): () => void {
  const all = (): HTMLElement[] =>
    [...row.querySelectorAll<HTMLElement>(items)].filter(item => !item.hasAttribute('disabled'))
  const settle = (to?: HTMLElement): void => {
    const now = all()
    const stop = to ?? now.find(item => item.tabIndex === 0) ?? now[0]
    // Written only on a change: this runs when the row changes.
    for (const item of now) {
      const index = item === stop ? 0 : -1
      if (item.getAttribute('tabindex') !== String(index)) item.tabIndex = index
    }
  }
  const itemOf = (event: Event): HTMLElement | undefined => {
    const target = event.target
    return target instanceof Node ? all().find(item => item.contains(target)) : undefined
  }
  const onKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    const at = itemOf(event)
    if (at === undefined) return
    const now = all()
    const across = getComputedStyle(row).direction === 'rtl' && /Left|Right/.test(event.key)
    const step = STEPS[event.key]
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? now.length - 1
          : step === undefined
            ? -1
            : (now.indexOf(at) + (across ? -step : step) + now.length) % now.length
    const to = now[index]
    if (to === undefined) return
    event.preventDefault()
    settle(to)
    to.focus()
  }
  // A press, or focus given by script, moves the stop with it.
  const onFocus = (event: FocusEvent): void => settle(itemOf(event))
  row.addEventListener('keydown', onKey)
  row.addEventListener('focusin', onFocus)
  const watch =
    typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(() => settle())
  watch?.observe(row, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled']
  })
  settle()
  return () => {
    row.removeEventListener('keydown', onKey)
    row.removeEventListener('focusin', onFocus)
    watch?.disconnect()
  }
}
