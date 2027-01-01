/**
 * A list kept in this browser and, for somebody signed in, in their account too: their characters,
 * their campaigns. The browser's copy is the one the screens read and write, so nothing waits on
 * the network and it all works signed out and offline. Each edit goes up as an op (`queue.ts`), a
 * moment after the last keystroke; what other devices changed comes down at a refresh.
 *
 * Whose copy it is stays written beside it (`Holding`). Signing out removes it (`kept`, for the
 * kit's `signOutHere`); a session that lapsed leaves it for the same account's next sign-in, and
 * another account's sign-in drops it. What was made signed out is nobody's yet, and joins whoever
 * signs in.
 */
import { createDeletes } from './deletes'
import { valueAt, withValueAt } from './merge'
import { type Body, diffBodies, type OpInput, patched, sameValue } from './op'
import type { LocalChange, SavedItem, SavedList, SavedListOptions, SavedStatus } from './list-types'
import { type Ask, createQueue, type Kept, type Waiting } from './queue'
import { stored } from './stored'
import { FOR_ACCOUNT, SAVED } from './wire'

const SEND_AFTER_MS = 800
/** The first and the longest pause before what did not arrive is sent again. */
const RETRY_MS = 5_000
const MAX_RETRY_MS = 120_000
/** A window that comes into focus reads the account again at most this often. */
const FOCUS_MS = 10_000
/** Answers that say nothing of the item: a lapsed session, a copy the account lost, a slow line. */
const TRY_AGAIN = new Set<number>([401, 404, 408, 425, 429, SAVED.another, SAVED.notYet])
/** Why an edit waits that only a shorter one gets past. */
const TOO_LARGE = 'tooLarge'

/**
 * Whose copy is in this browser: the account, and each item's `updatedAt` as the account has it
 * (0: never sent). An item not here was made signed out.
 */
type Holding = { account: string; at: Record<string, number> }

/**
 * An item's unsent edits, and what they started from. `from` is where pages before this kept an
 * unsent edit's start, with no `ops`; they can still read it.
 */
type Unsent = { from?: Body; sent: number[]; ops?: Omit<Waiting, 'was'>[] }

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw)
const isHolding = (raw: unknown): raw is Holding | null =>
  isRecord(raw) && typeof raw.account === 'string' && isRecord(raw.at)

const without = <V>(record: Record<string, V>, id: string): Record<string, V> => {
  const { [id]: _, ...rest } = record
  return rest
}

/** One list's saving. Each list makes its own, once, at module level. */
export function createSavedList<T extends SavedItem>(options: SavedListOptions<T>): SavedList {
  const { api, listName, session, all, upgrade, replace, holdingKey, forget } = options
  const accountId = session.account
  const signedIn = () => accountId() !== null

  let status: SavedStatus = 'local'
  const listeners = new Set<() => void>()
  const tell = () => {
    for (const listener of listeners) listener()
  }
  function setStatus(settled: SavedStatus) {
    // A send that answers after the session ended has no say.
    const next = signedIn() ? settled : 'local'
    if (status === next) return
    status = next
    tell()
  }

  const deletes = createDeletes(options.deletedKey)
  const holding = stored<Holding | null>(holdingKey, isHolding, null)
  const unsentEdits = stored(
    `${holdingKey}.bases`,
    isRecord as (raw: unknown) => raw is Record<string, Unsent>,
    {}
  )
  const openAsks = stored(`${holdingKey}.asks`, Array.isArray as (raw: unknown) => raw is Ask[], [])

  const at = (id: string): number | undefined => holding.get()?.at[id]
  /** Notes what the account has of an item (0: nothing yet), unless this copy is another's. */
  function note(id: string, updatedAt: number) {
    const account = accountId()
    const held = holding.get()
    if (account === null || (held && held.account !== account)) return
    holding.set({ account, at: { ...held?.at, [id]: updatedAt } })
  }
  const here = (id: string): T | undefined => all().find(item => item.id === id)
  const body = (item: T) => item as unknown as Body

  /** A request for this list, for the account whose copy it is; refused when another is signed in. */
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        [FOR_ACCOUNT]: holding.get()?.account ?? accountId() ?? ''
      }
    })
    // Somebody else signed in since, in another tab: learn who, and start over as them.
    if (res.status === SAVED.another) {
      void session.refresh()
      throw new Error('another account is signed in')
    }
    return res
  }

  /** What the site says of something it will never take, or null where trying again may do. */
  async function finalWord(res: Response): Promise<string | null> {
    if (res.status < 400 || res.status >= 500 || TRY_AGAIN.has(res.status)) return null
    const { errorMessage } = (await res.json().catch(() => ({}))) as { errorMessage?: unknown }
    return typeof errorMessage === 'string' ? errorMessage : `answered ${res.status}`
  }

  /** The open questions of one item, after its value moved on. */
  function reviseAsks(id: string, revise: (ask: Ask) => Ask | null) {
    const open = openAsks.get()
    const next = open.flatMap(ask => (ask.unitId === id ? (revise(ask) ?? []) : [ask]))
    if (sameValue(open, next)) return
    openAsks.set(next.length ? next : null)
    tell()
  }
  /** The account's value moved: the question stands, now against that one. */
  function aimAsks(item: T) {
    reviseAsks(item.id, ask => {
      const theirs = valueAt(item, ask.path)
      return sameValue(theirs, ask.mine) ? null : { ...ask, theirs }
    })
  }

  /** The account says an item is gone: so is what this browser has of it. */
  function drop(id: string) {
    reviseAsks(id, () => null)
    if (!here(id)) return
    replace(all().filter(item => item.id !== id))
    forget?.(id)
  }

  /** Items the site won't take yet. */
  const notYet = new Set<string>()

  const asKept = (item: T): Kept => {
    const whole = upgrade(item)
    return { id: whole.id, seq: whole.updatedAt, body: body(whole) }
  }

  const queue = createQueue({
    store: {
      read: () =>
        Object.entries(unsentEdits.get())
          .flatMap(([, { from, ops = [] }]) => {
            let was = from ?? {}
            return ops.map(w => {
              const waiting = { ...w, was }
              was = patched(was, w.op)
              return waiting
            })
          })
          .sort((a, b) => a.made - b.made),
      write(id, next) {
        const rest = without(unsentEdits.get(), id)
        const [first] = next
        if (first) {
          const ops = next.map(({ was: _, ...w }) => w)
          // An item new to the account started from nothing.
          const from = 'id' in first.was ? { from: first.was } : {}
          rest[id] = { ...from, sent: [], ops }
        }
        unsentEdits.set(Object.keys(rest).length ? rest : null)
      }
    },
    async send(op) {
      notYet.delete(op.unitId)
      const res = await request(api, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ops: [op] })
      })
      if (res.status === SAVED.gone) return { is: 'gone' }
      if (res.status === SAVED.tooLarge) return { is: 'refused', why: TOO_LARGE }
      if (res.status === SAVED.notYet) notYet.add(op.unitId)
      else if (res.status !== SAVED.conflict) {
        const why = await finalWord(res)
        if (why !== null) return { is: 'refused', why }
      }
      if (!res.ok && res.status !== SAVED.conflict) throw new Error(`save answered ${res.status}`)
      const { items } = (await res.json()) as { items: T[] }
      const item = items.find(each => each.id === op.unitId)
      if (!item) throw new Error('save answered without the item')
      return { is: res.ok ? 'applied' : 'conflict', unit: asKept(item) }
    },
    settled(id, kept, shown) {
      if (kept === null || shown === null) return drop(id)
      const now = here(id)
      note(id, kept.seq)
      if (!now) return
      const waits = queue.waiting(id).length > 0
      const updatedAt = waits ? Math.max(now.updatedAt, kept.seq + 1) : kept.seq
      const next = { ...shown, updatedAt } as unknown as T
      if (!sameValue(now, next)) replace(all().map(item => (item.id === id ? next : item)))
      aimAsks(next)
    },
    merge:
      options.mergeItem &&
      ((base, later, earlier) =>
        // One whose start is not known is never merged, so these are whole items.
        body(
          (options.mergeItem as NonNullable<typeof options.mergeItem>)(
            base as unknown as T,
            later as unknown as T,
            earlier as unknown as T
          )
        )),
    asks: options.asks,
    isAuto: options.isAuto,
    ask(asked) {
      openAsks.set([...openAsks.get(), ...asked])
      tell()
    }
  })

  function opOf(was: Body, item: T, baseSeq: number | null, source = 'page'): OpInput {
    const { patch, unset } = diffBodies(was, body(item))
    // The account stamps each copy itself.
    Reflect.deleteProperty(patch, 'updatedAt')
    const gone = unset.filter(field => field !== 'updatedAt')
    return {
      id: crypto.randomUUID(),
      unitId: item.id,
      baseSeq,
      at: item.updatedAt,
      kind: 'manual',
      source,
      patch,
      ...(gone.length ? { unset: gone } : {})
    }
  }

  const isUnsent = (item: T) => queue.waiting(item.id).length > 0 || at(item.id) !== item.updatedAt

  /** Sends what the account lacks of an item, as it is by then. */
  async function send(id: string): Promise<void> {
    const now = here(id)
    if (!now || !isUnsent(now)) return
    if (queue.waiting(id).length === 0) {
      const from = unsentEdits.get()[id]?.from
      // An edit a page before this one kept; or new to the account, or what it started from is not
      // known, when the whole item goes and the newer copy stands.
      if (from) queue.add(opOf(from, now, Number(from.updatedAt)), from)
      else queue.add(opOf({}, now, null), {})
    }
    await queue.flush(id)
  }

  /** Counts the times the copy was removed: an answer asked for before one writes nothing after it. */
  let removals = 0
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  function stopTimers() {
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
  }

  function removeCopy(ids: string[]) {
    removals++
    stopTimers()
    deletes.stopHolding()
    unsentEdits.set(null)
    openAsks.set(null)
    const gone = new Set(ids)
    replace(all().filter(item => !gone.has(item.id)))
    for (const id of ids) forget?.(id)
    deletes.set([])
    holding.set(null)
  }

  /** Before a merge: a copy left by another account's lapsed session goes, unsent edits too. */
  async function dropAnothers(): Promise<void> {
    const asked = removals
    // This tab may be the stale one: another may have signed somebody else in since.
    if (!(await session.refresh())) throw new Error('who is signed in is not known')
    if (asked !== removals) return
    const held = holding.get()
    const account = accountId()
    if (held && account !== null && held.account !== account) removeCopy(Object.keys(held.at))
  }

  const refusal = (id: string) => queue.waiting(id)[0]?.refused
  /** Why a delete was refused, until the next change here. */
  let keptThere: string | null = null
  const why = () =>
    keptThere ??
    all()
      .flatMap(({ id }) => refusal(id) ?? [])
      .find(each => each !== TOO_LARGE) ??
    null

  let retryIn = RETRY_MS
  let retry: ReturnType<typeof setTimeout> | null = null
  /** What the sends came to: saved only when the account has everything here. */
  function settleStatus(failed = false) {
    const unsent = all().filter(isUnsent)
    const told = deletes.late().length === 0
    if (!failed) {
      if (timers.size > 0 || queue.isSending()) return
      if (told && unsent.every(item => refusal(item.id) !== undefined)) {
        retryIn = RETRY_MS
        if (why() !== null) return setStatus('refused')
        return setStatus(unsent.length ? 'tooLarge' : 'saved')
      }
    }
    const waits =
      told && unsent.every(item => notYet.has(item.id) || refusal(item.id) !== undefined)
    setStatus(notYet.size > 0 && waits ? 'notYet' : 'failed')
    if (retry || !signedIn()) return
    retry = setTimeout(() => {
      retry = null
      void pull()
    }, retryIn)
    retryIn = Math.min(MAX_RETRY_MS, retryIn * 2)
  }
  const sent = () => settleStatus()
  const unsentNow = () => settleStatus(true)

  /** Deleted here while a refresh was on its way, whose list may still name them. */
  const deletedMeanwhile = new Set<string>()

  async function remove(id: string): Promise<void> {
    const res = await request(`${api}${id}/`, { method: 'DELETE', keepalive: true })
    const no = await finalWord(res)
    if (!res.ok && no === null) throw new Error(`delete answered ${res.status}`)
    deletes.set(deletes.pending().filter(x => x !== id))
    if (no === null) return
    // The account keeps it, so it comes back here.
    keptThere = no
    void (pulling ?? Promise.resolve()).then(pull)
  }

  let pulling: Promise<void> | null = null
  /** Reads the account's list, takes what is newer there, and sends what the account lacks. */
  function pull(): Promise<void> {
    pulling ??= readAccount().finally(() => {
      pulling = null
    })
    return pulling
  }

  async function readAccount(): Promise<void> {
    notYet.clear()
    setStatus('syncing')
    deletedMeanwhile.clear()
    try {
      const left = holding.get()
      if (left && left.account !== accountId()) await dropAnothers()
      const account = accountId()
      if (account === null) return setStatus('local')
      const asked = removals
      const before = holding.get()?.at ?? {}
      // The list may be read before one of these lands, and answer after it.
      const going = new Set(deletes.pending())
      const res = await request(api, { cache: 'no-store' })
      if (!res.ok) throw new Error(`list answered ${res.status}`)
      const answer = (await res.json()) as Record<string, T[]> & { deleted: string[] }
      if (asked !== removals) return
      const theirs = (answer[listName] ?? []).map(upgrade)
      const toDelete = deletes.pending()
      const told = new Set(deletes.late())
      const gone = new Set(answer.deleted)
      for (const id of gone) {
        queue.forget(id)
        drop(id)
      }
      const now = holding.get()?.at ?? {}
      /** A save answered while the list was on its way: newer than what the list says. */
      const landed = (id: string) => now[id] !== before[id]
      const held: Record<string, number> = {}
      const list: T[] = []
      for (const item of theirs) {
        const mine = here(item.id)
        if (deletedMeanwhile.has(item.id) || toDelete.includes(item.id)) {
          // It may be put back yet, on the copy it was deleted from.
          const from = now[item.id]
          if (!told.has(item.id) && from !== undefined) held[item.id] = from
          continue
        }
        if (going.has(item.id) && !mine) continue
        const stays =
          mine && (isUnsent(mine) || landed(item.id) || item.updatedAt <= (now[item.id] ?? 0))
        list.push(stays ? mine : item)
        held[item.id] = stays ? (now[item.id] ?? 0) : item.updatedAt
      }
      const known = new Set(theirs.map(item => item.id))
      for (const mine of all()) {
        if (known.has(mine.id)) continue
        list.push(mine)
        held[mine.id] = landed(mine.id) ? (now[mine.id] ?? 0) : 0
        // Not in the account: it goes up whole, unless that is what waits, and may be landing now.
        const first = queue.waiting(mine.id)[0]
        if (!landed(mine.id) && first && first.op.baseSeq !== null) queue.forget(mine.id)
      }
      replace(list)
      holding.set({ account, at: held })
      for (const item of list) {
        aimAsks(item)
        // Room may have been made since.
        if (refusal(item.id) !== TOO_LARGE) queue.retry(item.id)
      }
      const there = new Set(theirs.map(item => item.id))
      const sends = await Promise.allSettled([
        ...list.filter(isUnsent).map(item => send(item.id)),
        ...toDelete.filter(id => told.has(id) && there.has(id)).map(remove)
      ])
      if (asked !== removals) return
      if (sends.some(result => result.status === 'rejected')) return unsentNow()
      // Those the account never had, or had deleted already, need no telling. One deleted since
      // stays until its own request has landed.
      const settled = new Set(toDelete.filter(id => told.has(id) && !deletedMeanwhile.has(id)))
      deletes.set(deletes.pending().filter(id => !settled.has(id)))
      settleStatus()
      await options.afterPull?.()
    } catch {
      unsentNow()
    }
  }

  function onChange(change: LocalChange<T>) {
    keptThere = null
    if (change.kind === 'delete') {
      const { id } = change
      clearTimeout(timers.get(id))
      timers.delete(id)
      deletedMeanwhile.add(id)
      // Its edits stay until the account is told: it may be put back.
      const tellAccount = () => {
        queue.forget(id)
        if (signedIn()) remove(id).then(sent, unsentNow)
      }
      // Remembered either way: signed out, it is sent at the next sign-in.
      return deletes.add(id, tellAccount, change.hold)
    }
    const { item, was, source } = change
    const { id } = item
    // The player has gone past what they were asked; what the site changed by itself settles nothing.
    if (options.isAuto?.(source ?? 'page')) aimAsks(item)
    else
      reviseAsks(id, ask =>
        was && sameValue(valueAt(was, ask.path), valueAt(item, ask.path)) ? ask : null
      )
    if (was) {
      const base = at(id)
      const queued = queue.waiting(id)
      if (queued.length > 0 || (base !== undefined && base === was.updatedAt))
        queue.add(
          opOf(body(was), item, queued.at(-1)?.op.baseSeq ?? base ?? null, source),
          body(was)
        )
    }
    // The account's from now, sent or not: a lapse before it is sent must not pass it on.
    if (at(id) === undefined) note(id, 0)
    sendSoon(id)
  }

  function sendSoon(id: string) {
    if (!signedIn()) return
    clearTimeout(timers.get(id))
    setStatus('syncing')
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id)
        send(id).then(sent, unsentNow)
      }, SEND_AFTER_MS)
    )
  }

  let started = false
  function start() {
    if (started || typeof window === 'undefined') return
    started = true
    options.onLocalChange(onChange)
    let was = accountId()
    session.subscribe(() => {
      const now = accountId()
      if (now === was) return
      was = now
      // One still running is the last account's.
      if (now !== null) void (pulling ?? Promise.resolve()).then(pull)
      else setStatus('local')
    })
    if (was !== null) void pull()
    window.addEventListener('storage', event => {
      if (event.key === `${holdingKey}.asks`) return tell()
      // Signed out in another tab, which removed the copy: this one's session is over too.
      if (event.key !== holdingKey || event.newValue !== null) return
      removals++
      stopTimers()
      deletes.stopHolding()
      unsentEdits.set(null)
      // This tab's own notes on what is gone go with it.
      try {
        const old = JSON.parse(event.oldValue ?? 'null') as Holding | null
        const still = new Set(all().map(item => item.id))
        for (const id of Object.keys(old?.at ?? {})) if (!still.has(id)) forget?.(id)
      } catch {
        // Unreadable: it named nothing.
      }
      void session.refresh()
    })
    // What changed elsewhere (a sheet a Discord bot marked) shows when the tab comes back.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refresh()
    })
    window.addEventListener('online', refresh)
    // Beside another window (Discord, say) this one is never hidden: focus is its return.
    let focused = Date.now()
    window.addEventListener('focus', () => {
      if (Date.now() - focused < FOCUS_MS) return
      focused = Date.now()
      refresh()
    })
  }

  function refresh() {
    if (signedIn() && timers.size === 0) void pull()
  }

  /** One of an item whose delete can still be undone waits with it. */
  const asks = () => openAsks.get().filter(ask => here(ask.unitId) !== undefined)

  const unsavedItems = () =>
    all().filter(item => isUnsent(item) || options.unsavedBeside?.(item) === true)

  return {
    subscribe(listener) {
      start()
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    status: () => status,
    why: () => (status === 'refused' ? why() : null),
    refresh,
    isSaved: id => {
      const item = here(id)
      return item !== undefined && !isUnsent(item)
    },
    // A sign-in that ended leaves the account's copy here, and its deletes are sent at the next one.
    goesFromAccount: id => status !== 'local' || Boolean(at(id)),
    letGo: deletes.letGo,
    takeBack: id => {
      if (!deletes.takeBack(id)) return false
      deletedMeanwhile.delete(id)
      if (queue.waiting(id).length > 0) sendSoon(id)
      return true
    },
    gaveAway: id => {
      clearTimeout(timers.get(id))
      timers.delete(id)
      // A list still on its way may name it.
      deletedMeanwhile.add(id)
      queue.forget(id)
      replace(all().filter(item => item.id !== id))
      forget?.(id)
      refresh()
    },
    asks,
    answer(ask, keep) {
      if (!asks().some(each => each.id === ask.id)) return
      reviseAsks(ask.unitId, each => (each.id === ask.id ? null : each))
      if (keep === 'mine') options.update(ask.unitId, item => withValueAt(item, ask.path, ask.mine))
    },
    kept: {
      unsaved: () => {
        const deleted = deletes.pending().length
        const one = listName.slice(0, -1)
        return [
          // A value the player was not asked about yet is only here too.
          ...all()
            .filter(item => unsavedItems().includes(item) || asks().some(a => a.unitId === item.id))
            .map(options.nameOf),
          ...(deleted ? [`${deleted} deleted ${deleted === 1 ? one : listName}`] : [])
        ]
      },
      send: async () => {
        await options.settle?.()
        stopTimers()
        deletes.stopHolding()
        await pull()
        // What the refresh could not send, or what followed it (artwork just uploaded).
        stopTimers()
        await Promise.allSettled(unsavedItems().map(item => send(item.id)))
      },
      clear: () => removeCopy(all().map(item => item.id))
    },
    dropAnothers: async () => {
      const held = holding.get()
      if (held && signedIn() && held.account !== accountId()) await dropAnothers()
    }
  }
}
