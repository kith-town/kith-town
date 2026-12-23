import type { ReactNode } from 'react'

/** A page's own parts, or its fellows, listed in its side. Not on a phone, where it would stand before the page. */
export function SideNav({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav className="side-nav beside-only" aria-label={label}>
      {children}
    </nav>
  )
}
