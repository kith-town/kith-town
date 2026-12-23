import { useEffect, useRef, useState } from 'react'
import { useMe } from './api.ts'
import { clearText, draftKey, keepText, readText, type Where } from './drafts.ts'

/** What somebody changed in a form and hasn't saved: each field as it was saved, and as they left it. */
type Changes = Record<string, { was: unknown; now: unknown }>

const parse = (text: string | undefined): unknown => {
  try {
    return text ? JSON.parse(text) : undefined
  } catch {
    return undefined
  }
}

/** `base` with what was left behind over it. `moved`: a field was saved as something else since. */
export function pickUp<T extends object>(text: string | undefined, base: T) {
  const kept = (parse(text) ?? {}) as Partial<Changes>
  const draft = { ...base } as Record<string, unknown>
  /** Each field picked up, as it was saved when they changed it. */
  const was: Record<string, unknown> = {}
  let left = false
  let moved = false
  for (const [key, change] of Object.entries(kept)) {
    const saved = (base as Record<string, unknown>)[key]
    // Of another shape: kept by an older page. Saved as it was left: nothing to pick up.
    if (!change || change.now === saved) continue
    if (saved !== undefined && typeof change.now !== typeof saved) continue
    draft[key] = change.now
    was[key] = change.was
    left = true
    if (change.was !== saved) moved = true
  }
  return { draft: draft as T, was, left, moved }
}

/**
 * The fields of `draft` that aren't as saved, as `pickUp` reads them; undefined when there are none.
 * Of `together`, one changed keeps them all: a time means nothing without its day and zone.
 */
export function leaveBehind(
  base: object,
  draft: object,
  together: readonly string[] = [],
  /** For fields picked up and not saved since: as they were first, so what was saved in between is still said. */
  first: Record<string, unknown> = {}
): string | undefined {
  const saved = base as Record<string, unknown>
  const fields = Object.entries(draft)
  const changed = new Set(fields.filter(([key, now]) => now !== saved[key]).map(([key]) => key))
  if (together.some(key => changed.has(key))) for (const key of together) changed.add(key)
  const changes = fields.filter(([key]) => changed.has(key))
  return changes.length
    ? JSON.stringify(
        Object.fromEntries(
          changes.map(([k, now]) => [k, { was: k in first ? first[k] : saved[k], now }])
        )
      )
    : undefined
}

/** Where this browser keeps what the reader hasn't saved of one form, by account. */
export function useDraftKey(...form: string[]): string {
  const me = useMe().data
  return draftKey(me?.signedIn ? me.user.id : '', ...form)
}

/** Keeps `text` at `key` while there is any. Takes away only what this form kept, never another tab's. */
export function useKeeping(key: string, text: string | undefined, store?: Where): void {
  const own = useRef(readText(key, store))
  useEffect(() => {
    if (text !== undefined) {
      keepText(key, text, store)
      own.current = text
    } else if (own.current !== undefined && readText(key, store) === own.current) {
      clearText(key, store)
      own.current = undefined
    }
  }, [key, text, store])
}

type Landing = { text: string | undefined; sent?: object; fresh?: object }
const waiting = new Map<string, Set<(landing: Landing) => void>>()

/** What was sent from the form at `key` has been taken: it goes from this browser, and whoever has the form open hears. */
export function land(key: string, landing: Landing, store?: Where): void {
  if (landing.text !== undefined && readText(key, store) === landing.text) clearText(key, store)
  for (const hear of waiting.get(key) ?? []) hear(landing)
}

/** Hears `land`, though the form that sent it was left and this one opened since. */
export function useLanding(key: string, hear: (landing: Landing) => void): void {
  const latest = useRef(hear)
  useEffect(() => {
    latest.current = hear
  })
  useEffect(() => {
    const here = (landing: Landing) => latest.current(landing)
    const all = waiting.get(key) ?? new Set()
    waiting.set(key, all.add(here))
    // Gone from this browser in another tab: sent from there, or discarded.
    const elsewhere = (event: StorageEvent) => {
      if (event.key === key && event.newValue === null) here({ text: event.oldValue ?? undefined })
    }
    window.addEventListener('storage', elsewhere)
    return () => {
      all.delete(here)
      window.removeEventListener('storage', elsewhere)
    }
  }, [key])
}

/** A form's fields, kept from one visit to the next until they are saved. Key the form by `key`. */
export function useKeptEdit<T extends object>(
  key: string,
  saved: T,
  together?: readonly (keyof T & string)[]
) {
  const [start] = useState(() => pickUp(readText(key), saved))
  const [draft, setDraft] = useState<T>(start.draft)
  // What the draft was made from, so a refetch never reads as this person's edit.
  const [base, setSaved] = useState<T>(saved)
  const [first, setFirst] = useState(start.was)
  const [here, setHere] = useState(start.left)
  const text = leaveBehind(base, draft, together, first)
  useKeeping(key, text)
  useLanding(key, ({ sent, fresh }) => {
    if (!sent || !fresh) return
    setFirst({})
    setSaved(fresh as T)
    // What they typed while it was being saved is still theirs to save.
    setDraft(now => {
      const typed = Object.entries(now).filter(
        ([k, v]) => v !== (sent as Record<string, unknown>)[k]
      )
      return { ...(fresh as T), ...Object.fromEntries(typed) }
    })
  })
  // Said until they are saved or undone, then not again of what is typed next.
  if (here && text === undefined) {
    setHere(false)
    setFirst({})
  }
  return {
    draft,
    setDraft,
    base,
    /** Takes the answer to a save of `draft`: what is saved now is what the form starts from. */
    sent: (answer: Promise<T>) => {
      answer.then(
        fresh => land(key, { text, sent: draft, fresh }),
        () => {} // Refused: the form says so.
      )
    },
    /** What to say of changes picked up, or null. Against what is saved now: a later read may say otherwise than the first. */
    left: here
      ? {
          moved: pickUp(text, saved).moved,
          discard: () => {
            setSaved(saved)
            setDraft(saved)
          }
        }
      : null
  }
}
