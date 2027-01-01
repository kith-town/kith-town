/**
 * A player's item open on their GM's page: kept in memory only, never in the GM's own list. Each
 * edit goes to the player's account (`handleGmEdit` in `d1.ts`) a moment after the last one, and
 * lands beside whatever the player changed meanwhile. Where both changed one value, the later edit
 * stands, and nobody is asked: the log says which were the GM's.
 */
import type { LogRow } from './history'
import type { SavedItem } from './list-types'
import { merge3 } from './merge'
import { type Body, isEmptyOp, opOf, sameValue } from './op'
import { type Answer, createQueue, type Kept, type Waiting } from './queue'
import { GM_EDIT, GM_EDITS, SAVED } from './wire'

const SEND_AFTER_MS = 600
/** The first and the longest pause before what did not arrive is sent again. */
const RETRY_MS = 2_000
const MAX_RETRY_MS = 60_000
/** How often what a closed page left is sent again: about a minute of trying. */
const TRIES_ONCE_CLOSED = 5
/** Clocks nearer than this count as the same. */
const SAME_CLOCK_MS = 5_000
/** A browser lets a request outlive its page up to 64 KiB. */
const MOST_KEPT_ALIVE = 60_000
/** The player has gone, taken the item away or deleted it, or this is no longer their GM. */
const GONE = new Set<number>([403, 404, SAVED.gone])

export type GmCopyStatus = 'loading' | 'saved' | 'saving' | 'failed' | 'refused' | 'gone'

export interface GmCopyState<T> {
  readonly item: T | null
  /** The item's GM edits, newest first. */
  readonly edits: readonly LogRow[]
  readonly status: GmCopyStatus
  /** Why the last edit was not taken, when `refused`: the item is back as it was. */
  readonly why?: string | undefined
}

export interface GmCopy<T> {
  subscribe(listener: () => void): () => void
  /** The same object until something changes. */
  state(): GmCopyState<T>
  update(change: (item: T) => T): void
  /** Reads the account again, unless an edit waits. */
  refresh(): Promise<void>
  /** Sends what waits now. */
  send(): Promise<void>
  /** Sends what waits and stops: a page that goes away. */
  close(): void
}

export interface GmCopyOptions<T extends SavedItem> {
  /** The site's address for this item (`handleGmEdit`). */
  readonly api: string
  readonly id: string
  /** Fills in what an older copy lacks, and what the player keeps to themselves. */
  readonly upgrade?: ((item: T) => T) | undefined
  /** Keeps an edited item within its limits. */
  readonly settle?: ((item: T) => T) | undefined
  /** As the list's own `mergeItem`. */
  readonly mergeItem?: ((base: T, later: T, earlier: T) => T) | undefined
}

export function createGmCopy<T extends SavedItem>(options: GmCopyOptions<T>): GmCopy<T> {
  const { api, id, upgrade = x => x, settle = x => x, mergeItem } = options
  let state: GmCopyState<T> = { item: null, edits: [], status: 'loading' }
  const listeners = new Set<() => void>()
  function set(next: Partial<GmCopyState<T>>) {
    state = { ...state, why: undefined, ...next }
    for (const listener of listeners) listener()
  }

  /** The account's copy, as it last came. */
  let kept: Kept | null = null
  const body = (item: T) => item as unknown as Body
  function take(raw: T): Kept {
    const item = upgrade(raw)
    kept = { id, seq: item.updatedAt, body: body(item) }
    return kept
  }
  const shown = (from: Body) => from as unknown as T

  let waiting: readonly Waiting[] = []
  let closed = false
  /** How far the server's clock is ahead of this one: the later edit wins, so they must agree. */
  let ahead = 0
  async function ask(init: RequestInit): Promise<Response> {
    const res = await fetch(api, { credentials: 'same-origin', ...init })
    const date = Date.parse(res.headers.get('date') ?? '')
    const apart = date - Date.now()
    // The header counts whole seconds, so a small difference says nothing.
    if (!Number.isNaN(date)) ahead = Math.abs(apart) > SAME_CLOCK_MS ? apart : 0
    return res
  }
  const queue = createQueue({
    store: {
      read: () => waiting,
      write: (_, next) => {
        waiting = next
      }
    },
    async send(op): Promise<Answer> {
      const sent = new TextEncoder().encode(JSON.stringify({ ops: [op] }))
      const res = await ask({
        method: 'POST',
        keepalive: sent.byteLength < MOST_KEPT_ALIVE,
        headers: { 'content-type': 'application/json' },
        body: sent
      })
      if (GONE.has(res.status)) return { is: 'gone' }
      if (!res.ok && res.status !== SAVED.conflict) {
        if (res.status >= 500 || [401, 408, 425, 429].includes(res.status))
          throw new Error(`save answered ${res.status}`)
        const { errorMessage } = (await res.json().catch(() => ({}))) as { errorMessage?: unknown }
        const why = typeof errorMessage === 'string' ? errorMessage : `answered ${res.status}`
        return { is: 'refused', why }
      }
      const { items, edits } = (await res.json()) as { items: [T]; edits: LogRow[] }
      state = { ...state, edits }
      return { is: res.ok ? 'applied' : 'conflict', unit: take(items[0]) }
    },
    settled(_, now, next) {
      if (now === null || next === null) return set({ item: null, status: 'gone' })
      set({ item: shown({ ...next, updatedAt: now.seq }) })
    },
    merge: (base, later, earlier) =>
      mergeItem
        ? body(mergeItem(shown(base), shown(later), shown(earlier)))
        : merge3(base, later, earlier)
  })

  let timer: ReturnType<typeof setTimeout> | undefined
  let reading: ReturnType<typeof setTimeout> | undefined
  let retryIn = RETRY_MS
  let triesLeft = TRIES_ONCE_CLOSED
  function sendIn(ms: number) {
    clearTimeout(timer)
    timer = setTimeout(() => void send(), ms)
  }

  function pause(): number {
    const ms = retryIn
    retryIn = Math.min(MAX_RETRY_MS, retryIn * 2)
    return ms
  }

  async function send(): Promise<void> {
    clearTimeout(timer)
    timer = undefined
    if (queue.waiting(id).length === 0) return
    try {
      await queue.flush(id)
    } catch {
      set({ status: 'failed' })
      if (closed && triesLeft-- <= 0) return
      if (timer === undefined) sendIn(pause())
      return
    }
    retryIn = RETRY_MS
    const why = queue.waiting(id)[0]?.refused
    if (why !== undefined) {
      queue.forget(id)
      return set({ item: kept && shown(kept.body), status: 'refused', why })
    }
    // Another run may have been refused, or found the item gone, while this one waited its turn.
    if (['saving', 'failed'].includes(state.status) && queue.waiting(id).length === 0)
      set({ status: 'saved' })
  }

  async function refresh(): Promise<void> {
    if (closed || state.status === 'gone') return
    clearTimeout(reading)
    try {
      const res = await ask({ cache: 'no-store' })
      if (GONE.has(res.status)) {
        queue.forget(id)
        return set({ item: null, status: 'gone' })
      }
      if (!res.ok) throw new Error(`answered ${res.status}`)
      const { item, edits } = (await res.json()) as { item: T; edits: LogRow[] }
      // An edit since the question was asked: its own answer is the newer one.
      if (queue.waiting(id).length > 0 || item.updatedAt < (kept?.seq ?? 0)) return
      const next = take(item)
      if (state.item && sameValue(state.item, next.body) && state.status === 'saved') {
        if (!sameValue(state.edits, edits)) set({ edits })
        return
      }
      retryIn = RETRY_MS
      // Why an edit was refused stays up until the next one.
      const { status, why } = state
      const now = status === 'refused' ? { status, why } : { status: 'saved' as const }
      set({ item: shown(next.body), edits, ...now })
    } catch {
      if (state.item !== null || closed) return
      set({ status: 'failed' })
      clearTimeout(reading)
      reading = setTimeout(() => void refresh(), pause())
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    state: () => state,
    update(change) {
      const was = state.item
      if (was === null || kept === null || closed) return
      const next = settle(change(was))
      const baseSeq = queue.waiting(id).at(-1)?.op.baseSeq ?? kept.seq
      const op = opOf(body(was), body(next), {
        unitId: id,
        baseSeq,
        at: Date.now() + ahead,
        source: GM_EDIT
      })
      if (isEmptyOp(op)) return
      queue.add(op, body(was))
      set({ item: { ...next, updatedAt: was.updatedAt }, status: 'saving' })
      sendIn(SEND_AFTER_MS)
    },
    refresh,
    send,
    close() {
      closed = true
      clearTimeout(reading)
      void send()
    }
  }
}

/** The GM edits of one of the player's own items, newest first; `api` is the list's address. */
export async function readGmEdits(api: string, id: string): Promise<LogRow[]> {
  const res = await fetch(`${api}${id}/${GM_EDITS}/`, { credentials: 'same-origin' })
  if (!res.ok) throw new Error(`answered ${res.status}`)
  return ((await res.json()) as { edits: LogRow[] }).edits
}
