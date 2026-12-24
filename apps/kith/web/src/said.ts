import { useCallback, useEffect, useRef, useState } from 'react'
import { focusWords } from '@kithtown/ui/focus'

/** True for a few seconds after `now()`: how long "Saved." shows. */
export function useJustNow(ms = 6_000): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!on) return
    const timer = setTimeout(() => setOn(false), ms)
    return () => clearTimeout(timer)
  }, [on, ms])
  return [on, setOn]
}

/**
 * Keeps the keyboard's place in a list as its rows go: on the row that comes into the
 * place of the one that went, or on the heading over the list once it is the last.
 * A list that goes with its last row takes its heading with it: `otherwise` is what stands then.
 * Give `list` to the <ul> and call `going` with the row's index as its change is asked for.
 */
export function useListPlace<T extends HTMLElement>(count: number, otherwise = 'main h1') {
  const list = useRef<T>(null)
  const at = useRef<number | null>(null)
  const had = useRef(count)
  useEffect(() => {
    const index = at.current
    const fewer = count < had.current
    had.current = count
    if (index === null || !fewer) return
    at.current = null
    const active = document.activeElement
    if (active && active !== document.body) return
    const rows = list.current?.children
    const row = rows?.[index] ?? rows?.[rows.length - 1]
    const button = row?.querySelector<HTMLElement>('st-menu, st-button, a[href]')
    if (button) button.focus()
    else
      focusWords(
        list.current?.closest('section')?.querySelector<HTMLElement>('h2') ??
          document.querySelector<HTMLElement>(otherwise)
      )
  }, [count, otherwise])
  const going = useCallback((index: number) => {
    at.current = index
  }, [])
  return { list, going }
}

/**
 * A button that shows only while there is something to save goes once it is saved, and takes the
 * keyboard's place with it: that moves to what `ref` holds, the words that say so.
 */
export function useKeepsPlace<T extends HTMLElement>(shown: boolean) {
  const ref = useRef<T>(null)
  const was = useRef(shown)
  useEffect(() => {
    if (was.current && !shown && document.activeElement === document.body) focusWords(ref.current)
    was.current = shown
  }, [shown])
  return ref
}

/** Puts something on the clipboard, and says so for two seconds. */
export function useCopy(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false)
  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      },
      // No clipboard: the address is on the Party tab, selectable.
      () => {}
    )
  }
  return [copied, copy]
}

/**
 * Takes something away with a few seconds to change your mind: it is asked of Kith.town only once
 * they are up, or as the page is left. Refused, the thing is back where it was.
 */
export function useRemoval(remove: () => Promise<unknown>, ms = 8_000) {
  const [state, setState] = useState<'here' | 'going' | 'gone'>('here')
  const latest = useRef(remove)
  latest.current = remove
  const going = useRef(false)
  const commit = useCallback(() => {
    if (!going.current) return
    going.current = false
    setState('gone')
    latest.current().catch(() => setState('here'))
  }, [])
  useEffect(() => {
    if (state !== 'going') return
    const timer = setTimeout(commit, ms)
    // Sent on the way out it can hang behind a game's service worker until the browser closes, so
    // it goes while the page still stands; `pagehide` is for the browsers without the other.
    window.addEventListener('beforeunload', commit)
    window.addEventListener('pagehide', commit)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('beforeunload', commit)
      window.removeEventListener('pagehide', commit)
    }
  }, [state, ms, commit])
  useEffect(() => commit, [commit])
  return {
    state,
    start: () => {
      going.current = true
      setState('going')
    },
    undo: () => {
      going.current = false
      setState('here')
    }
  }
}
