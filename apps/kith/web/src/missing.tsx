import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Hours } from './components/HoursFields.tsx'

/** What a form still needs: by its field's id, what to do there, or something falsy once it is there. */
export type Missing = Record<string, string | false | null | undefined>

export interface Needs {
  /** Asked at the press: true to go on, or it marks what is missing and goes to the first of it. */
  ready: () => boolean
  /** The props of a field that may be missing; `hint` is the id of what already describes it. */
  mark: (id: string, hint?: string) => { 'aria-invalid'?: true; 'aria-describedby'?: string }
  /** The words beside that field. */
  say: (id: string) => ReactNode
  /** Nothing has been pressed yet: for a form opened again. */
  reset: () => void
}

/**
 * A button that sends something new is never gray: pressed too soon, it says beside each field
 * what is missing there. Nothing is said before the first press, and each goes as its field is
 * filled. In place of `required`, whose bubble the browser words, shows one at a time and takes away.
 */
export function useMissing(missing: Missing): Needs {
  /** Counts the presses, so a second one goes back to the first field too. */
  const [asked, setAsked] = useState(0)
  const first = useRef<string | null>(null)
  // Once the words stand, so a screen reader reads them with the field.
  useEffect(() => {
    if (asked && first.current) document.getElementById(first.current)?.focus()
  }, [asked])
  const said = (id: string) => (asked ? missing[id] || null : null)
  return {
    ready: () => {
      first.current = Object.keys(missing).find(id => missing[id]) ?? null
      setAsked(n => (first.current ? n + 1 : 0))
      return first.current === null
    },
    mark: (id, hint) => {
      const by = [said(id) ? `${id}-missing` : null, hint].filter(Boolean).join(' ')
      return {
        ...(said(id) ? { 'aria-invalid': true as const } : {}),
        ...(by ? { 'aria-describedby': by } : {})
      }
    },
    say: id =>
      said(id) ? (
        <p className="missing" id={`${id}-missing`}>
          {said(id)}
        </p>
      ) : null,
    reset: () => setAsked(0)
  }
}

/** What `HoursFields` with this `id` still needs. The closing time comes with the start, so it is asked for only without it. */
export function hoursMissing(
  id: string,
  { day, starts, ends }: Hours,
  pickDay = 'Pick a day.'
): Missing {
  return {
    [`${id}-day`]: !day && pickDay,
    [`${id}-starts`]: !starts && 'Pick a start time.',
    [`${id}-ends`]: starts !== '' && !ends && 'Pick an end time.'
  }
}
