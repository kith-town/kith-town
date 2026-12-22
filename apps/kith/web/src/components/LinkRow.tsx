import { useEffect, useRef, type ComponentPropsWithoutRef } from 'react'
import { useRouterState } from '@tanstack/react-router'

/** How far the row fades at an edge with more past it, as styles.css has it. */
const FADE = 48

/**
 * A row of links around a page (the dashboard's list, a campaign's or a
 * circle's tabs). On a phone it stays one row and scrolls sideways
 * (styles.css), so the open page's own link is brought into view, and the row
 * fades at an edge with more links past it (`data-more`).
 */
export function LinkRow(props: ComponentPropsWithoutRef<'nav'>) {
  const row = useRef<HTMLElement>(null)
  const settled = useRef('')
  const path = useRouterState({ select: state => state.resolvedLocation?.pathname })
  // After every render: a link that arrives with its data moves the ones after
  // it. It acts once a page and width, so it never undoes the reader's own scroll.
  useEffect(() => {
    const nav = row.current
    const open = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !open || nav.scrollWidth <= nav.clientWidth) return
    const now = `${path} ${nav.scrollWidth}`
    if (settled.current === now) return
    settled.current = now
    // Only sideways: scrollIntoView could move the page as well.
    const { left, right } = open.getBoundingClientRect()
    const box = nav.getBoundingClientRect()
    // Clear of the fade at either edge, too.
    if (left < box.left + FADE || right > box.right - FADE)
      nav.scrollLeft += (left + right) / 2 - (box.left + box.right) / 2
  })
  useEffect(() => {
    const nav = row.current
    if (!nav) return
    const look = () => {
      // Under a pixel either way is the browser's rounding, not another link.
      const start = nav.scrollLeft > 1
      const end = nav.scrollLeft < nav.scrollWidth - nav.clientWidth - 1
      const more = [start && 'start', end && 'end'].filter(Boolean).join(' ')
      if (more) nav.dataset['more'] = more
      else delete nav.dataset['more']
    }
    const size = new ResizeObserver(look)
    const watch = () => {
      size.disconnect()
      size.observe(nav)
      for (const link of nav.children) size.observe(link)
    }
    // A link that arrives with its data makes the row longer.
    const links = new MutationObserver(watch)
    links.observe(nav, { childList: true })
    nav.addEventListener('scroll', look, { passive: true })
    watch()
    return () => {
      size.disconnect()
      links.disconnect()
      nav.removeEventListener('scroll', look)
    }
  }, [])
  return <nav ref={row} {...props} />
}
