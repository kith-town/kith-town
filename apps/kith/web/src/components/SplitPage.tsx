import type { ReactNode } from 'react'
import { Campaign } from '@kithtown/ui/kith/react/campaign'

/**
 * A page in the split view every site in the family shares (Jrvs, Dec 23): coal across the top and
 * down one side, and the page beside it. The side holds what the page is of and what is next, the
 * same on each of its tabs, and stays in view; the tabs are in the header, over the page they
 * change. On a phone it is one column: the name, the side, the tabs, then the page.
 *
 * The kit's `<st-campaign halves>` lays it out; styles.css (`.halves`) has Kith's paint. It is the
 * page's `<main>`. Coal in either mode, so what stands on it wears the dark roles.
 */
export function SplitPage({
  name,
  titled = false,
  over,
  sideLabel,
  side,
  tabs,
  actions,
  children
}: {
  /** What the page is of: its one h1, unless `titled`. */
  name: ReactNode
  /** The page beside it has the h1, so this is a plain line. */
  titled?: boolean
  /** What stands over the name: the way back. */
  over?: ReactNode
  /** What a screen reader calls the side. */
  sideLabel?: string
  side?: ReactNode
  tabs?: ReactNode
  /** The page's buttons, at the header's far end. */
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <main className={side ? 'halves' : 'halves whole'}>
      <Campaign halves {...(sideLabel ? { railLabel: sideLabel } : {})}>
        <div slot="head" data-st-mode="dark" className="halves-head">
          {over}
          {titled ? <p className="halves-name">{name}</p> : <h1>{name}</h1>}
        </div>
        {actions ? (
          <div slot="actions" data-st-mode="dark" className="halves-actions">
            {actions}
          </div>
        ) : null}
        {side ? (
          <div slot="rail" data-st-mode="dark" className="halves-side">
            {side}
          </div>
        ) : null}
        {tabs ? (
          <div slot="tabs" data-st-mode="dark">
            {tabs}
          </div>
        ) : null}
        {children}
      </Campaign>
    </main>
  )
}

/** A split page nothing is known of yet: all coal, under its header. */
export function SplitBlank() {
  return <main className="halves" data-st-mode="dark" aria-busy="true" />
}
