// What a reader was writing and hasn't saved, kept in this tab so a reload or a press on Back
// doesn't lose it. Signing out (`../sign-out.ts`) warns of what is here, then removes it, in
// this browser's other tabs too. Not a public entry.

/** What everything kept here is under. */
const PREFIX = 'st-draft:'
/** Written as drafts are removed: every tab holds its own, and hears of it. */
const CLEARED = 'st-drafts-cleared'

interface Kept {
  /** What it is called, for the warning at sign-out. */
  readonly name: string
  readonly value: unknown
}

const keys = (): string[] => {
  try {
    return Object.keys(sessionStorage).filter(key => key.startsWith(PREFIX))
  } catch {
    // Storage is off, so nothing is kept.
    return []
  }
}

const read = (key: string): Kept | undefined => {
  try {
    return (JSON.parse(sessionStorage.getItem(key) ?? 'null') as Kept | null) ?? undefined
  } catch {
    return undefined
  }
}

const drop = (key: string): void => {
  try {
    sessionStorage.removeItem(key)
  } catch {
    // Nothing kept.
  }
}

const dropAll = (): void => {
  for (const key of keys()) drop(key)
}

let hearing = false
/** From the first draft on, this tab's go when somebody signs out in another. */
function hear(): void {
  if (hearing || typeof window === 'undefined') return
  hearing = true
  window.addEventListener('storage', event => {
    if (event.key === CLEARED && event.newValue !== null) dropAll()
  })
}

export function keepDraft(key: string, name: string, value: unknown): void {
  hear()
  try {
    sessionStorage.setItem(PREFIX + key, JSON.stringify({ name, value } satisfies Kept))
  } catch {
    // No room, or storage is off: it still saves as it always did.
  }
}

export function readDraft<Value>(key: string): Value | undefined {
  hear()
  return read(PREFIX + key)?.value as Value | undefined
}

export const clearDraft = (key: string): void => drop(PREFIX + key)

/** What is kept here, by name. */
export const draftNames = (): string[] =>
  keys().map(key => read(key)?.name || 'something you were writing')

export function clearDrafts(): void {
  dropAll()
  try {
    localStorage.setItem(CLEARED, String(Date.now()))
    localStorage.removeItem(CLEARED)
  } catch {
    // Storage is off in the other tabs as well.
  }
}
