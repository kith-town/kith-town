/**
 * What one list (`list.ts`) deleted on this device that the account has not been told about: kept
 * in the browser, as it may wait there for a sign-in. A delete the screen still offers to undo is
 * held until that offer goes, since the account never takes a deleted id again.
 */
export interface Deletes {
  pending(): string[]
  set(ids: string[]): void
  late(): string[]
  add(id: string, tell: () => void, hold?: boolean): void
  letGo(id: string): void
  takeBack(id: string): boolean
  stopHolding(): void
}

export function createDeletes(key: string): Deletes {
  function pending(): string[] {
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? '[]')
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  }
  function set(ids: string[]) {
    try {
      if (ids.length) localStorage.setItem(key, JSON.stringify(ids))
      else localStorage.removeItem(key)
    } catch {
      // Storage is blocked: the delete is sent now or not at all.
    }
  }

  /** Those the screen offers to undo, and how to tell the account of each. */
  const held = new Map<string, () => void>()
  /** Can't be undone any more: the account is told. */
  function letGo(id: string) {
    const tell = held.get(id)
    held.delete(id)
    tell?.()
  }
  // The page goes, and the offer with it.
  if (typeof window !== 'undefined')
    window.addEventListener('pagehide', () => {
      for (const id of [...held.keys()]) letGo(id)
    })

  return {
    pending,
    set,
    /** Those the account should have been told of by now. */
    late: () => pending().filter(id => !held.has(id)),
    /** Remembers a delete, and tells the account: now, or at `letGo` while it is held. */
    add(id: string, tell: () => void, hold = false) {
      set([...new Set([...pending(), id])])
      if (hold) held.set(id, tell)
      else tell()
    },
    letGo,
    /** Takes a delete back, unless the account may have been told. */
    takeBack(id: string): boolean {
      const waits = held.delete(id) && pending().includes(id)
      if (waits) set(pending().filter(x => x !== id))
      return waits
    },
    /** Nothing can be undone any more: what is pending goes with the next send. */
    stopHolding: () => held.clear()
  }
}
