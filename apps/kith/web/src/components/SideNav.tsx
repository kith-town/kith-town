import type { ReactNode } from 'react'
import { LinkRow } from './LinkRow.tsx'

/**
 * A page's own parts, or its views, listed in its side. On a phone it is one row over the page that
 * scrolls sideways, or, where the page has its own way there (`beside`), not there at all.
 */
export function SideNav({
  label,
  beside = false,
  children
}: {
  label: string
  beside?: boolean
  children: ReactNode
}) {
  return (
    <LinkRow className={beside ? 'side-nav beside-only' : 'side-nav side-row'} aria-label={label}>
      {children}
    </LinkRow>
  )
}

/** One line of a {@link SideNav}, with how many are there. */
export function Counted({ children, count }: { children: ReactNode; count: number | undefined }) {
  return (
    <>
      {children} <span className="num">{count ?? ''}</span>
    </>
  )
}
