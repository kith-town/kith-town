import type { Visibility } from './api.ts'

/**
 * A page being written, kept in this browser until it is saved or cancelled,
 * so Back or a reload never loses it. One per page and per account; signing
 * out takes them all away. `updatedAt` is the saved page it was written from,
 * null for a page that wasn't there yet.
 */
export interface PageDraft {
  title: string
  body: string
  visibility: Visibility
  updatedAt: number | null
}

type Writing = Omit<PageDraft, 'updatedAt'>

/** Whether two hold the same writing: nothing to keep, then. Kith trims a title as it saves it. */
export const sameWriting = (a: Writing, b: Writing) =>
  a.title.trim() === b.title.trim() && a.body === b.body && a.visibility === b.visibility

/** What everything kept here is under: `<prefix><person>/<page…>`, each part encoded. */
const PREFIX = 'kith.draft:'

export const draftKey = (userId: string, ...page: string[]): string =>
  PREFIX + [userId, ...page].map(encodeURIComponent).join('/')

export function readDraft(key: string): PageDraft | undefined {
  try {
    const kept = localStorage.getItem(key)
    return kept ? (JSON.parse(kept) as PageDraft) : undefined
  } catch {
    return undefined
  }
}

export function keepDraft(key: string, draft: PageDraft): void {
  try {
    localStorage.setItem(key, JSON.stringify(draft))
  } catch {
    // No room, or storage is off: the page still saves as it always did.
  }
}

/** Takes away `writing`, never what another tab has kept in its place since. */
export function clearDraft(key: string, writing: Writing | undefined): void {
  const kept = readDraft(key)
  if (kept && writing && sameWriting(kept, writing)) localStorage.removeItem(key)
}

/** Only ever read inside a `try`: a browser that blocks storage throws at its very name. */
export type Where = 'local' | 'session'
const storage = (where: Where): Storage => (where === 'session' ? sessionStorage : localStorage)

/** Words not saved yet, kept the same way: a recap, a form's changes. In the `session` they go with the tab. */
export function readText(key: string, store: Where = 'local'): string | undefined {
  try {
    return storage(store).getItem(key) ?? undefined
  } catch {
    return undefined
  }
}

export function keepText(key: string, text: string, store: Where = 'local'): void {
  try {
    storage(store).setItem(key, text)
  } catch {
    // As for a page.
  }
}

export function clearText(key: string, store: Where = 'local'): void {
  try {
    storage(store).removeItem(key)
  } catch {
    // Nothing kept.
  }
}

export const hashOf = (text: string) =>
  [...text].reduce((hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) | 0, 7)

/** Written as drafts are cleared, so this browser's other tabs hear of it: each holds its own `sessionStorage`. */
const CLEARED = 'kith.drafts-cleared'

/** In another tab somebody signed out: this one's words go too, on the page and kept. */
export function clearWithOtherTabs(): void {
  window.addEventListener('storage', event => {
    if (event.key !== CLEARED || !event.newValue) return
    clearOwn()
    window.location.reload()
  })
}

export function clearDrafts(): void {
  clearOwn()
  try {
    localStorage.setItem(CLEARED, String(Date.now()))
    localStorage.removeItem(CLEARED)
  } catch {
    // Storage is off, so nothing is kept in the others either.
  }
}

function clearOwn(): void {
  try {
    for (const store of [localStorage, sessionStorage])
      for (const key of Object.keys(store)) if (key.startsWith(PREFIX)) store.removeItem(key)
  } catch {
    // Nothing kept.
  }
}
