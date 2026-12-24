// The hook for `@kithtown/ui/held`: spread what it answers on the element a
// page's parts are in, and link `@kithtown/ui/held.css`.
import { useEffect, useState } from 'react'
import { type Waiting, hold } from '../held'

/** What the element holding a page's parts wears. */
export interface Held {
  readonly 'aria-busy': boolean
  readonly 'data-waiting'?: Waiting
}

/** Holds the page's parts while `waiting`, four seconds at most. */
export function useHeldWhile(waiting: boolean): Held {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!waiting) return
    return hold(state => setLate(state === 'late')).over
  }, [waiting])
  if (!waiting) return { 'aria-busy': false }
  return { 'aria-busy': true, 'data-waiting': late ? 'late' : 'held' }
}
