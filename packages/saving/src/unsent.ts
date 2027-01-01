/**
 * A list's unsent edits in localStorage, by item, each with what the first of them started from.
 * Pages before edits kept that start here too, under the same key, and either can read the other's.
 */
import { type Body, patched, sameValue } from './op'
import type { QueueStore, Waiting } from './queue'
import { isRecord, stored } from './stored'

/**
 * `from` and `sent` are all that pages before edits kept: the item as the account last had it, and
 * the `updatedAt` of each whole save since that got no answer. They can still read `from`.
 */
type Unsent = { from?: Body; sent: number[]; ops?: Omit<Waiting, 'was'>[] }

export interface UnsentEdits extends QueueStore {
  /** What an item's unsent edits started from; undefined where that is not known. */
  from(id: string): Body | undefined
  /** The account's copy of an item. Where it is a save an older page got no answer to, edits start from it. */
  landed(item: Body): void
  clear(): void
}

export function createUnsent(key: string): UnsentEdits {
  const edits = stored(key, isRecord as (raw: unknown) => raw is Record<string, Unsent>, {})
  return {
    read: () =>
      Object.values(edits.get())
        .flatMap(({ from, ops = [] }) => {
          let was = from ?? {}
          return ops.map(w => {
            const waiting = { ...w, was }
            was = patched(was, w.op)
            return waiting
          })
        })
        .sort((a, b) => a.made - b.made),
    write(id, next) {
      const { [id]: old, ...rest } = edits.get()
      const [first] = next
      if (first) {
        const ops = next.map(({ was: _, ...w }) => w)
        // An item new to the account started from nothing.
        const from = 'id' in first.was ? { from: first.was } : {}
        // Until the account's copy is read, one of those saves may be what it has.
        const sent = old?.sent && sameValue(old.from, from.from) ? old.sent : []
        rest[id] = { ...from, sent, ops }
      }
      edits.set(Object.keys(rest).length ? rest : null)
    },
    from: id => edits.get()[id]?.from,
    landed(item) {
      const all = edits.get()
      const id = String(item.id)
      if (!all[id]?.sent?.includes(Number(item.updatedAt))) return
      edits.set({ ...all, [id]: { ...all[id], from: item, sent: [] } })
    },
    clear: () => edits.set(null)
  }
}
