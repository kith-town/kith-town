#!/usr/bin/env bun
/**
 * The nightly copy of the three sites' live databases into the private R2
 * bucket `db-copies`, and putting one back. docs/RESTORING.md has the steps.
 *
 *   bun scripts/copy-databases.ts nightly                 # copy all three, then rehearse
 *   bun scripts/copy-databases.ts rehearse [night]        # restore each into a throwaway database, compare, delete it
 *   bun scripts/copy-databases.ts restore <name> [night]  # restore one into a new database and leave it
 *
 * Nothing here writes to a live database: a restore always makes a new one.
 * This repository's logs are public, so it never prints a row, or the address
 * a dump downloads from: that address needs no sign-in.
 *
 * Reads CLOUDFLARE_API_TOKEN (D1 and R2, edit) and CLOUDFLARE_ACCOUNT_ID.
 */
import { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import { type Usage, usageIn } from './usage-totals'

/** The live databases. `orrey` is Kith.town's: D1 databases cannot be renamed. */
export const DATABASES: Readonly<Record<string, string>> = {
  orrey: '6d2002e5-7c34-48ee-8177-7d29422160ce',
  'su-shared': '10bc74c2-6953-42f3-875b-71dd62f54856',
  'dh-shared': 'b6bfe2cb-33d9-41d1-af14-d43c92292a4c'
}

const BUCKET = 'db-copies'
/** Its lifecycle rule deletes copies after this many days. */
const DAYS_KEPT = 30
const REHEARSAL = 'restore-rehearsal-'
/** Polls of one export or import before giving up, a second apart. */
const MOST_POLLS = 120
/** What D1 answers when asked about an import that is already done. */
const IMPORT_OVER = 'Not currently importing anything'
/** The longest one request may take, in milliseconds. */
const PATIENCE = 60_000

type Counts = Record<string, number>

export interface Copy {
  key: string
  sha256: string
  /** Rows in each table. */
  tables: Counts
}

/**
 * What a night wrote, written last: `manifest.json` when every database is in, else `partial.json`,
 * which a restore of one it does hold can use.
 */
export interface Manifest {
  takenAt: string
  databases: Record<string, Copy>
}

export interface Cloudflare {
  accountId: string
  token: string
  /** Stands in for Cloudflare in tests. */
  fetch?: ((url: string, init?: RequestInit) => Promise<Response>) | undefined
  /** Milliseconds between polls. */
  wait?: number | undefined
}

/** `2026-12-26T0941Z`: a second run the same day has its own folder, since the bucket's lock refuses overwrites. */
export const nightOf = (at: Date): string => `${at.toISOString().slice(0, 16).replace(':', '')}Z`

const quoted = (name: string): string => `"${name.replaceAll('"', '""')}"`
const COUNTED = `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY name`
/** Fewer than D1's 100 columns in a result. */
const TABLES_AT_ONCE = 50

async function countRows(
  ask: (sql: string) => Promise<Record<string, unknown>[]>
): Promise<Counts> {
  const names = (await ask(COUNTED)).map(row => String(row['name']))
  const counts: Counts = {}
  for (let from = 0; from < names.length; from += TABLES_AT_ONCE) {
    const some = names.slice(from, from + TABLES_AT_ONCE)
    const columns = some.map(name => `(SELECT count(*) FROM ${quoted(name)}) AS ${quoted(name)}`)
    const [row] = await ask(`SELECT ${columns.join(', ')}`)
    for (const name of some) counts[name] = Number(row?.[name])
  }
  return counts
}

/** An SQL error up to what it quotes, which can be somebody's words. */
const unquoted = (message: string): string => message.replace(/["'`].*/s, '…')

/** Loads a dump into SQLite in memory, for as long as `read` takes. */
async function withDump<T>(sql: string, read: (db: Database) => T | Promise<T>): Promise<T> {
  const db = new Database(':memory:')
  try {
    // As D1 imports it: rows arrive before the rows they point at.
    db.run('PRAGMA foreign_keys = OFF')
    try {
      db.run(sql)
    } catch (error) {
      throw new Error(`the dump does not load: ${unquoted(String(error))}`)
    }
    return await read(db)
  } finally {
    db.close()
  }
}

/** Counts a dump's rows: a dump that can't be read back is no copy. */
export function countDump(sql: string): Promise<Counts> {
  return withDump(sql, async db => {
    const [check] = db.query('PRAGMA integrity_check').values()
    if (check?.[0] !== 'ok') throw new Error('the dump fails its integrity check')
    return countRows(async ask => db.query(ask).all() as Record<string, unknown>[])
  })
}

/** What {@link usageIn} counts in a dump. */
const usageOf = (name: string, sql: string, at: Date): Promise<Usage> =>
  withDump(sql, db => usageIn(name, db, at))

/** What a semicolon can hide in (text, a quoted name, a comment), or a semicolon that ends a statement. */
const SQL_PIECE = /'[^']*'|"[^"]*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\/|;/g

/**
 * A dump with every table made before any row goes in. Cloudflare's own order puts rows ahead of
 * tables they point at, which its import then refuses ("no such table").
 */
export function tablesFirst(sql: string): string {
  const tables: string[] = []
  const others: string[] = []
  let from = 0
  const take = (to?: number) => {
    const statement = sql.slice(from, to)
    ;(/^\s*CREATE TABLE\s/i.test(statement) ? tables : others).push(statement)
  }
  for (const piece of sql.matchAll(SQL_PIECE)) {
    if (piece[0] !== ';') continue
    take(piece.index + 1)
    from = piece.index + 1
  }
  take()
  return ['PRAGMA defer_foreign_keys=TRUE;', ...tables, ...others].join('\n')
}

/** The tables whose rows in `found` are fewer than both counts around it, or more than both. */
export function wrongTables(before: Counts, found: Counts, after: Counts = before): string[] {
  const names = new Set([before, found, after].flatMap(counts => Object.keys(counts)))
  return [...names].filter(name => {
    const [a, n, b] = [before[name], found[name], after[name]]
    if (a === undefined || n === undefined || b === undefined) return true
    return !(n >= Math.min(a, b) && n <= Math.max(a, b))
  })
}

function client({ accountId, token, fetch: send = fetch, wait = 1000 }: Cloudflare) {
  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}`
  const authorization = `Bearer ${token}`

  /** What went wrong on the way, without the address: a signed one is as good as a key. */
  async function request(url: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await send(url, { ...init, signal: AbortSignal.timeout(PATIENCE) })
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error'
      throw new Error(`no answer from ${new URL(url).host} (${name})`)
    }
  }

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await request(`${base}${path}`, {
      method,
      headers: { authorization, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
    const answer = (await response.json().catch(() => null)) as {
      success?: boolean
      errors?: { code: number; message: string }[]
      result?: T
    } | null
    if (!response.ok || answer?.success !== true) {
      const why = answer?.errors
        ?.map(error => `${unquoted(error.message)} (${error.code})`)
        .join('; ')
      throw new Error(`${method} ${path}: HTTP ${response.status}${why ? `, ${why}` : ''}`)
    }
    return answer.result as T
  }

  interface Progress {
    success?: boolean
    status?: 'active' | 'complete' | 'error'
    at_bookmark?: string
    error?: string
    filename?: string
    upload_url?: string
    result?: { signed_url?: string }
  }

  /** Asks again until Cloudflare says it finished. */
  async function finish(path: string, first: Progress, again: object): Promise<Progress> {
    let now = first
    for (let poll = 0; now.status !== 'complete'; poll++) {
      // An import that ended between two asks: the row counts say how it went.
      if (now.error?.startsWith(IMPORT_OVER)) return now
      if (now.status === 'error' || now.success === false)
        throw new Error(`${path}: ${unquoted(now.error ?? 'failed')}`)
      // Without its bookmark, asking again would start another.
      if (!now.at_bookmark) throw new Error(`${path}: not finished, and no bookmark to follow`)
      if (poll === MOST_POLLS) throw new Error(`${path}: still not finished, giving up`)
      await Bun.sleep(wait)
      now = await call<Progress>('POST', path, { ...again, current_bookmark: now.at_bookmark })
    }
    return now
  }

  const object = (key: string) =>
    `/r2/buckets/${BUCKET}/objects/${key.split('/').map(encodeURIComponent).join('/')}`

  return {
    call,

    count: (id: string): Promise<Counts> =>
      countRows(async sql => {
        const [answer] = await call<{ results: Record<string, unknown>[] }[]>(
          'POST',
          `/d1/database/${id}/query`,
          { sql }
        )
        return answer?.results ?? []
      }),

    async export(id: string): Promise<string> {
      const path = `/d1/database/${id}/export`
      const ask = { output_format: 'polling' }
      const done = await finish(path, await call<Progress>('POST', path, ask), ask)
      const from = done.result?.signed_url
      if (!from) throw new Error(`${path}: finished without a file`)
      const file = await request(from)
      if (!file.ok) throw new Error(`${path}: the file answered HTTP ${file.status}`)
      return file.text()
    },

    async import(id: string, sql: string): Promise<void> {
      const path = `/d1/database/${id}/import`
      const etag = createHash('md5').update(sql).digest('hex')
      const start = await call<Progress>('POST', path, { action: 'init', etag })
      // Cloudflare has this very file already, and is importing it.
      if (!start.upload_url) {
        await finish(path, start, { action: 'poll' })
        return
      }
      const sent = await request(start.upload_url, { method: 'PUT', body: sql })
      if (!sent.ok) throw new Error(`${path}: the upload answered HTTP ${sent.status}`)
      const taken = await call<Progress>('POST', path, {
        action: 'ingest',
        etag,
        filename: start.filename
      })
      await finish(path, taken, { action: 'poll' })
    },

    async put(key: string, body: Uint8Array<ArrayBuffer> | string): Promise<void> {
      const response = await request(`${base}${object(key)}`, {
        method: 'PUT',
        headers: { authorization, 'content-type': 'application/octet-stream' },
        body
      })
      if (!response.ok) throw new Error(`R2 refused ${key}: HTTP ${response.status}`)
    },

    async get(key: string): Promise<Uint8Array<ArrayBuffer>> {
      const response = await request(`${base}${object(key)}`, { headers: { authorization } })
      if (!response.ok) throw new Error(`R2 has no ${key}: HTTP ${response.status}`)
      return new Uint8Array(await response.arrayBuffer())
    }
  }
}

type Client = ReturnType<typeof client>

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** One database's dump, held against the live row counts from just before and just after it. */
async function dump(
  cf: Client,
  name: string,
  id: string
): Promise<{ sql: string; tables: Counts }> {
  for (let tries = 1; ; tries++) {
    const before = await cf.count(id)
    const sql = await cf.export(id)
    const tables = await countDump(sql)
    const wrong = wrongTables(before, tables, await cf.count(id))
    if (wrong.length === 0) return { sql, tables }
    // Rows can come and go between the counts; twice running is a bad dump.
    if (tries === 2) throw new Error(`${name}: rows don't match the live ${wrong.join(', ')}`)
  }
}

/** Copies every database, the others too when one fails, and writes down what is in. */
export async function copyAll(account: Cloudflare, at: Date = new Date()): Promise<Manifest> {
  const cf = client(account)
  const night = nightOf(at)
  const manifest: Manifest = { takenAt: at.toISOString(), databases: {} }
  const failed: string[] = []
  const usage: Record<string, Usage> = {}
  for (const [name, id] of Object.entries(DATABASES)) {
    try {
      const { sql, tables } = await dump(cf, name, id)
      const bytes = Bun.gzipSync(new TextEncoder().encode(sql))
      const key = `${night}/${name}.sql.gz`
      await cf.put(key, bytes)
      manifest.databases[name] = { key, sha256: sha256(bytes), tables }
      console.log(`${name}: ${Object.keys(tables).length} tables, ${bytes.length} bytes, ${key}`)
      // A copy is kept whether or not its people could be counted.
      try {
        usage[name] = await usageOf(name, sql, at)
      } catch (error) {
        console.error(`${name}: usage not counted, ${unquoted(String(error))}`)
      }
    } catch (error) {
      failed.push(name)
      console.error(`${name}: ${error instanceof Error ? error.message : 'failed'}`)
    }
  }
  const whole = failed.length === 0
  await cf.put(`${night}/${whole ? 'manifest' : 'partial'}.json`, JSON.stringify(manifest))
  if (Object.keys(usage).length === Object.keys(DATABASES).length)
    // The copies are in: numbers that can't be saved don't stop them being rehearsed.
    await cf
      .put(`${night}/usage.json`, JSON.stringify(usage))
      .catch(error => console.error(`usage not saved, ${unquoted(String(error))}`))
  if (!whole) throw new Error(`not copied: ${failed.join(', ')}`)
  return manifest
}

/** The night named, or the newest one that holds each of `names`. */
async function manifestOf(
  cf: Client,
  names: readonly string[],
  night: string | undefined,
  now: Date
): Promise<Manifest> {
  for (let back = 0; back <= DAYS_KEPT; back++) {
    const day = new Date(now.getTime() - back * 86_400_000).toISOString().slice(0, 10)
    const prefix = night === undefined ? `${day}T` : `${night}/`
    const found = await cf.call<{ key: string }[]>(
      'GET',
      `/r2/buckets/${BUCKET}/objects?prefix=${encodeURIComponent(prefix)}`
    )
    const keys = found
      .map(object => object.key)
      .filter(key => /\/(manifest|partial)\.json$/.test(key))
    for (const key of keys.sort().reverse()) {
      const manifest = JSON.parse(new TextDecoder().decode(await cf.get(key))) as Manifest
      if (names.every(name => Object.hasOwn(manifest.databases, name))) return manifest
    }
    if (night !== undefined) throw new Error(`${night} has no copy of ${names.join(', ')}`)
  }
  throw new Error(`no copy of ${names.join(', ')} in the last ${DAYS_KEPT} days`)
}

/** Restores one copy into a new database called `as`, checks every table's rows, and gives its id. */
async function restoreInto(cf: Client, name: string, copy: Copy, as: string): Promise<string> {
  const started = performance.now()
  const bytes = await cf.get(copy.key)
  if (sha256(bytes) !== copy.sha256) throw new Error(`${copy.key} is not the file that was saved`)
  const { uuid } = await cf.call<{ uuid: string }>('POST', '/d1/database', { name: as })
  try {
    await cf.import(uuid, tablesFirst(new TextDecoder().decode(Bun.gunzipSync(bytes))))
    const wrong = wrongTables(copy.tables, await cf.count(uuid))
    if (wrong.length > 0)
      throw new Error(`${name}: restored with other rows in ${wrong.join(', ')}`)
  } catch (error) {
    await cf.call('DELETE', `/d1/database/${uuid}`)
    throw error
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  const tables = Object.keys(copy.tables).length
  console.log(`${name}: ${copy.key} restored in ${seconds} s, all ${tables} tables match`)
  return uuid
}

/** Restores every database of a night into a throwaway one, and deletes it. */
export async function rehearse(
  account: Cloudflare,
  night?: string,
  now: Date = new Date()
): Promise<void> {
  const cf = client(account)
  // A run cut off partway leaves its database, and everybody's data in it.
  const left = await cf.call<{ uuid: string; name: string }[]>(
    'GET',
    `/d1/database?name=${REHEARSAL}&per_page=100`
  )
  for (const { uuid, name } of left)
    if (name.startsWith(REHEARSAL)) await cf.call('DELETE', `/d1/database/${uuid}`)

  const manifest = await manifestOf(cf, Object.keys(DATABASES), night, now)
  for (const name of Object.keys(DATABASES)) {
    const copy = manifest.databases[name]
    if (!copy) continue
    const uuid = await restoreInto(cf, name, copy, `${REHEARSAL}${name}-${now.getTime()}`)
    await cf.call('DELETE', `/d1/database/${uuid}`)
  }
  // Kith.town looks for this one too. Named for now, as the bucket refuses overwrites.
  const key = `${nightOf(new Date(manifest.takenAt))}/restored-${now.getTime()}.json`
  await cf.put(key, JSON.stringify({ restoredAt: now.toISOString() }))
}

/** Restores one database into a new one that stays, and says its name and id. */
export async function restore(
  account: Cloudflare,
  name: string,
  night?: string,
  now: Date = new Date()
): Promise<{ name: string; id: string }> {
  if (!Object.hasOwn(DATABASES, name))
    throw new Error(`which database? ${Object.keys(DATABASES).join(', ')}`)
  const cf = client(account)
  const copy = (await manifestOf(cf, [name], night, now)).databases[name]
  if (!copy) throw new Error(`that night has no copy of ${name}`)
  const as = `${name}-restored-${nightOf(now).toLowerCase()}`
  return { name: as, id: await restoreInto(cf, name, copy, as) }
}

async function main([verb, ...rest]: string[]): Promise<void> {
  const token = process.env['CLOUDFLARE_API_TOKEN']
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID']
  if (!token || !accountId) throw new Error('set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID')
  const account = { token, accountId }
  if (verb === 'nightly') {
    await copyAll(account)
    await rehearse(account)
  } else if (verb === 'rehearse') await rehearse(account, rest[0] || undefined)
  else if (verb === 'restore') {
    const made = await restore(account, rest[0] ?? '', rest[1] || undefined)
    console.log(`Left in place: ${made.name}, id ${made.id}. Next: docs/RESTORING.md`)
  } else throw new Error('nightly, rehearse or restore?')
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2))
  } catch (error) {
    // The message alone: the rest of an error can hold an address or a row.
    console.error(error instanceof Error ? error.message : 'failed')
    process.exit(1)
  }
}
