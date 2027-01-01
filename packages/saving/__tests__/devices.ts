import { Database } from 'bun:sqlite'
import {
  type D1Like,
  type D1List,
  type D1Statement,
  handleSavedList,
  SAVED_OPS_SQL,
  savedListSql
} from '../src/d1'
import { createSavedList } from '../src/list'
import type { LocalChange, SavedList, SavedListOptions } from '../src/list-types'

/** Browsers that share one account, each with its own storage, and the real D1 routes behind them. */
export type Item = {
  id: string
  updatedAt: number
  notes: string
  hp: number
  tags?: string[]
  class?: string
}
export type Me = { accountId: string }

export function database(): D1Like & { sqlite: Database } {
  const sqlite = new Database(':memory:')
  sqlite.exec('pragma foreign_keys = on; create table accounts (account_id text primary key)')
  sqlite.exec(savedListSql('items') + SAVED_OPS_SQL)
  sqlite.exec("insert into accounts values ('ana'), ('bo')")
  type Now = D1Statement & { runNow: () => unknown }
  const statement = (query: string, values: unknown[] = []): Now => ({
    bind: (...next) => statement(query, next),
    first: async () => (sqlite.query(query).get(...(values as [])) as never) ?? null,
    all: async () => ({ results: sqlite.query(query).all(...(values as [])) as never }),
    runNow: () => sqlite.query(query).run(...(values as []))
  })
  return {
    sqlite,
    prepare: query => statement(query),
    batch: async statements => sqlite.transaction(() => statements.map(s => (s as Now).runNow()))()
  }
}

export type Way = 'ok' | 'down' | 'lost'

export interface Account {
  db: ReturnType<typeof database>
  call(url: string, init: RequestInit | undefined, who: string | null): Promise<Response>
  /** An item as the account has it. */
  item(id?: string): Item | null
  ops(): Record<string, string>[]
  seed(item: Item): void
  /** A slow line: what a save waits for before the database sees it. */
  beforePost?: (() => Promise<unknown>) | undefined
  /** How far its clock is past its usual start. */
  ahead?: number
}

/** The account's side: what each browser's `fetch` reaches. */
export function server(extra: Partial<D1List<Me>> = {}): Account {
  const db = database()
  const list: D1List<Me> = { table: 'items', one: 'item', maxBytes: 2_000, most: 5, ...extra }
  let clock = 1_000_000
  const call = async (url: string, init: RequestInit | undefined, who: string | null) => {
    if (init?.method === 'POST') await self.beforePost?.()
    return who === null
      ? new Response('{}', { status: 401 })
      : ((await handleSavedList(
          new Request(`https://x.test${url}`, init),
          db,
          { accountId: who },
          list,
          ++clock + (self.ahead ?? 0)
        )) ?? new Response('{}', { status: 404 }))
  }
  const self: Account = {
    db,
    call,
    item: (id = 'item-a'): Item | null => {
      const row = db.sqlite
        .query('select body from items where id = ? and deleted_at is null')
        .get(id)
      return row ? JSON.parse((row as { body: string }).body) : null
    },
    ops: () =>
      db.sqlite.query('select * from saved_ops order by seq').all() as Record<string, string>[],
    seed: (item: Item) =>
      void db.sqlite.run(
        'insert into items values (?1, ?2, ?3, ?4, null) on conflict do update set body = ?3, updated_at = ?4',
        ['ana', item.id, JSON.stringify(item), item.updatedAt]
      )
  }
  return self
}

export interface Device {
  way: Way
  slow: number
  requests: number
  /** Saves on their way. */
  posting: number
  /** What the answer to a save waits for. */
  holdSaves?: Promise<void> | undefined
  storage: Map<string, string>
  use(): void
  /** Opens the page, or opens it again: the list and storage stay, memory goes. */
  open(): Promise<void>
  list(): Item[]
  set(next: Item[]): void
  at(id?: string): Item | undefined
  edit(change: Partial<Item>, id?: string, source?: string): void
  remove(id?: string, hold?: boolean): void
  saved(): SavedList
  send(): Promise<void>
  /** Waits until nothing is on its way, or about to be. */
  idle(): Promise<void>
  signIn(next: string | null): void
}

/** Timers the pages set, which would outlive their test and reach the next one's account. */
const timers = new Set<ReturnType<typeof setTimeout>>()
const wait = globalThis.setTimeout
const pageTimeout = (run: () => void, ms?: number): ReturnType<typeof setTimeout> => {
  const timer = wait(run, ms)
  timers.add(timer)
  return timer
}
/** Every page is closed: nothing it meant to do later happens. */
export function closePages(): void {
  for (const timer of timers) clearTimeout(timer)
  timers.clear()
}

export async function until(is: () => boolean): Promise<void> {
  while (!is()) await Bun.sleep(1)
}

/** One browser. Only one runs at a time as far as globals go: `use` puts its own in place. */
export function device(account: Account, options: Partial<SavedListOptions<Item>> = {}): Device {
  const storage = new Map<string, string>()
  let who: string | null = 'ana'
  const heard = new Set<() => void>()
  let list: Item[] = []
  let tell: (change: LocalChange<Item>) => void = () => {}
  const self = {
    way: 'ok' as Way,
    slow: 0,
    requests: 0,
    posting: 0,
    holdSaves: undefined as Promise<void> | undefined,
    storage
  }
  let saved: SavedList
  let under = 0
  const fetch = async (url: string, init?: RequestInit) => {
    self.requests++
    if (self.way === 'down') throw new TypeError('offline')
    const lost = self.way === 'lost' && init?.method === 'POST'
    under++
    if (init?.method === 'POST') self.posting++
    try {
      const answer = await account.call(url, init, who)
      await Bun.sleep(self.slow)
      if (init?.method === 'POST') await self.holdSaves
      if (lost) throw new TypeError('no answer')
      return answer
    } finally {
      under--
      if (init?.method === 'POST') self.posting--
    }
  }
  const at = (id = 'item-a') => list.find(item => item.id === id)
  const edit = (change: Partial<Item>, id = 'item-a', source?: string) => {
    const was = at(id)
    const updatedAt = Math.max(Date.now(), (was?.updatedAt ?? 0) + 1)
    const item = { ...(was ?? { id, notes: '', hp: 0 }), ...change, updatedAt }
    list = [item, ...list.filter(each => each.id !== id)]
    tell({ kind: 'save', item, ...(was ? { was } : {}), source })
  }
  /** Nothing is on its way, or about to be. */
  const idle = async () => {
    for (let still = 0; still < 4; still++) {
      if (under > 0 || saved.status() === 'syncing') still = 0
      await Bun.sleep(1)
    }
  }
  const use = () => {
    const stubs = {
      window: new EventTarget(),
      document: new EventTarget(),
      fetch,
      setTimeout: pageTimeout,
      localStorage: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => void storage.set(k, v),
        removeItem: (k: string) => void storage.delete(k)
      }
    }
    for (const [name, value] of Object.entries(stubs))
      Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  }
  const make = () =>
    createSavedList<Item>({
      api: '/api/items/',
      listName: 'items',
      deletedKey: 'items.deleted',
      holdingKey: 'items.holding',
      session: {
        account: () => who,
        subscribe: listener => {
          heard.add(listener)
          return () => heard.delete(listener)
        },
        refresh: async () => true
      },
      asks: () => false,
      nameOf: item => item.id,
      all: () => list,
      upgrade: item => item,
      replace: next => {
        list = next
      },
      update: (id, change) => edit(change(at(id) as Item), id),
      onLocalChange: listener => {
        tell = listener
        return () => {}
      },
      ...options
    })
  return Object.assign(self, {
    use,
    idle,
    async open() {
      use()
      saved = make()
      saved.subscribe(() => {})
      await idle()
    },
    list: () => list,
    set: (next: Item[]) => {
      list = next
    },
    at,
    edit,
    remove(id = 'item-a', hold?: boolean) {
      list = list.filter(item => item.id !== id)
      tell({ kind: 'delete', id, hold })
    },
    saved: () => saved,
    async send() {
      use()
      await saved.kept.send()
    },
    signIn(next: string | null) {
      use()
      who = next
      for (const listener of heard) listener()
    }
  })
}
