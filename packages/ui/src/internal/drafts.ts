// What a reader was writing and hasn't saved, kept in this tab so a reload or a press on Back
// doesn't lose it. Signing out (`../sign-out.ts`) warns of what is here, then removes it, in
// this browser's other tabs too. Not a public entry.

/** What everything kept here is under. */
const PREFIX = 'st-draft:'
/**
 * When somebody last signed out here. Each tab holds its own drafts: an open one hears of this at
 * once, and one that wasn't listening drops what is older as soon as it looks.
 */
const CLEARED = 'st-drafts-cleared'

interface Kept {
  /** What it is called, for the warning at sign-out. */
  readonly name: string
  readonly at: number
  readonly value: unknown
}

const listeners = new Set<() => void>()

/** Storage throws where it is off, and `sessionStorage` isn't there on a server: nothing is kept then. */
const quietly = <Value>(does: () => Value, or: Value): Value => {
  try {
    return does()
  } catch {
    return or
  }
}

const drop = (key: string): void => quietly(() => sessionStorage.removeItem(key), undefined)

/** One kept since the last sign-out; an older one goes. */
function read(key: string): Kept | undefined {
  const kept = quietly(() => JSON.parse(sessionStorage.getItem(key) ?? 'null') as Kept | null, null)
  if (kept === null) return undefined
  if (kept.at > quietly(() => Number(localStorage.getItem(CLEARED)), 0)) return kept
  drop(key)
  return undefined
}

const keys = (): string[] =>
  quietly(() => Object.keys(sessionStorage).filter(key => key.startsWith(PREFIX)), [])

/** Every draft goes, and whoever has one open is told. */
function dropAll(): void {
  for (const key of keys()) drop(key)
  for (const tell of [...listeners]) tell()
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === CLEARED && event.newValue !== null) dropAll()
  })
  // Reading one drops it where somebody signed out meanwhile.
  for (const key of keys()) read(key)
}

/** Calls `tell` when somebody signs out, here or in another tab; answers how to stop. */
export function whenCleared(tell: () => void): () => void {
  listeners.add(tell)
  return () => listeners.delete(tell)
}

export const keepDraft = (key: string, name: string, value: unknown): void =>
  // With no room it still saves as it always did.
  quietly(
    () =>
      sessionStorage.setItem(
        PREFIX + key,
        JSON.stringify({ name, at: Date.now(), value } satisfies Kept)
      ),
    undefined
  )

export const readDraft = <Value>(key: string): Value | undefined =>
  read(PREFIX + key)?.value as Value | undefined

export const clearDraft = (key: string): void => drop(PREFIX + key)

/** What is kept here, by name. */
export const draftNames = (): string[] => keys().flatMap(key => read(key)?.name ?? [])

export function clearDrafts(): void {
  dropAll()
  quietly(() => localStorage.setItem(CLEARED, String(Date.now())), undefined)
}
