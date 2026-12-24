import { useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const ID = 'afloat'

/**
 * Where what floats over a page hangs from: a strip before the footer, which keeps to the window's
 * foot and comes to rest over the footer, never on it. It has no height, but on a phone or tablet
 * with a stop sign, which then stands on ground of its own (`.afloat` in styles.css).
 */
export function AfloatStrip() {
  return <div id={ID} className="afloat" />
}

/** Hangs `children` from the strip. */
export function Afloat({ children }: { children: ReactNode }) {
  const [strip, setStrip] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => setStrip(document.getElementById(ID)), [])
  return strip && createPortal(children, strip)
}
