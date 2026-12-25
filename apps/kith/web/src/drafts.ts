/** What everything kept here is under: `<prefix><person>/<page…>`, each part encoded. */
const PREFIX = 'kith.draft:'

export const draftKey = (userId: string, ...page: string[]): string =>
  PREFIX + [userId, ...page].map(encodeURIComponent).join('/')

/** Only ever read inside a `try`: a browser that blocks storage throws at its very name. */
export type Where = 'local' | 'session'
const storage = (where: Where): Storage => (where === 'session' ? sessionStorage : localStorage)

/**
 * Words not saved yet, kept in this browser until they are saved or cancelled, so Back or a reload
 * never loses them: a page of the wiki, a recap, a form's changes. Signing out takes them all away.
 * In the `session` they go with the tab.
 */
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
    // No room, or storage is off: they still save as they always did.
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
