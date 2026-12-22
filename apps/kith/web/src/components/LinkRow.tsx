import { useEffect, useRef, type ComponentPropsWithoutRef } from 'react'
import { useRouterState } from '@tanstack/react-router'

/**
 * A row of links around a page (the dashboard's list, a campaign's or a
 * circle's tabs). On a phone it stays one row and scrolls sideways
 * (styles.css), so the open page's own link is brought into view.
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
    if (left < box.left || right > box.right)
      nav.scrollLeft += (left + right) / 2 - (box.left + box.right) / 2
  })
  return <nav ref={row} {...props} />
}
