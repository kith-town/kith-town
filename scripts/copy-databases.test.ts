import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import {
  type Cloudflare,
  copyAll,
  countDump,
  DATABASES,
  nightOf,
  rehearse,
  restore,
  tablesFirst,
  wrongTables
} from './copy-databases'

const DUMP = `PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE IF NOT EXISTS "seats" (person INTEGER REFERENCES people(id));
INSERT INTO "seats" ("person") VALUES(2);
CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT);
INSERT INTO "people" ("id","name") VALUES(1,'Ann');
INSERT INTO "people" ("id","name") VALUES(2,'O''Neil; -- not a comment');
CREATE TRIGGER people_gone AFTER DELETE ON people BEGIN DELETE FROM seats WHERE person = OLD.id; END;
`
const AT = new Date('2026-12-26T09:41:30Z')
const NIGHT = '2026-12-26T0941Z'

/** A Cloudflare with D1 databases in memory and one bucket. */
function pretend(
  over: { dump?: (id: string) => string; loses?: boolean; refuses?: 'export' | 'upload' } = {}
) {
  const databases = new Map<string, Database>()
  const names = new Map<string, string>()
  const bucket = new Map<string, Uint8Array>()
  const uploads = new Map<string, string>()
  /** As D1 imports: at once, holding every row to the tables it points at. */
  const load = (db: Database, sql: string) => {
    db.run('PRAGMA foreign_keys = ON')
    db.transaction(() => db.run(sql))()
  }
  for (const id of Object.values(DATABASES)) {
    const db = new Database(':memory:')
    load(db, tablesFirst(DUMP))
    databases.set(id, db)
  }
  const ok = (result: unknown) => Response.json({ success: true, errors: [], result })

  const send = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const { host, pathname, searchParams } = new URL(url)
    const method = init.method ?? 'GET'
    if (host === 'signed.example') {
      if (method === 'PUT') {
        if (over.refuses === 'upload') throw new Error(`cannot reach ${url}?signature=secret`)
        uploads.set(pathname, String(init.body))
        return new Response()
      }
      return new Response((over.dump ?? (() => DUMP))(pathname.slice(1)))
    }
    const body =
      typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : {}
    const key = decodeURIComponent(pathname.split('/db-copies/objects/')[1] ?? '')
    if (key && method === 'PUT') {
      bucket.set(key, new Uint8Array(await new Response(init.body).arrayBuffer()))
      return ok({})
    }
    if (key) {
      const found = bucket.get(key)
      return found ? new Response(new Uint8Array(found)) : new Response('', { status: 404 })
    }
    if (pathname.endsWith('/db-copies/objects')) {
      const prefix = searchParams.get('prefix') ?? ''
      return ok(
        [...bucket.keys()].filter(name => name.startsWith(prefix)).map(name => ({ key: name }))
      )
    }
    const [id = '', action] = (pathname.split('/d1/database')[1] ?? '').split('/').slice(1)
    if (method === 'DELETE') {
      databases.delete(id)
      return ok(null)
    }
    if (!id && method === 'GET')
      return ok(
        [...names].filter(([uuid]) => databases.has(uuid)).map(([uuid, name]) => ({ uuid, name }))
      )
    if (!id) {
      const uuid = `new-${names.size}`
      names.set(uuid, body.name)
      databases.set(uuid, new Database(':memory:'))
      return ok({ uuid })
    }
    const db = databases.get(id)
    if (!db)
      return Response.json(
        { success: false, errors: [{ code: 7404, message: 'gone' }] },
        { status: 404 }
      )
    if (action === 'query') return ok([{ results: db.query(body.sql).all() }])
    if (action === 'export') {
      if (over.refuses === 'export')
        return ok({ success: false, error: 'near "it"s private": syntax error' })
      // Under way on the first ask, done on the next.
      if (!body.current_bookmark) return ok({ status: 'active', at_bookmark: 'b' })
      return ok({ status: 'complete', result: { signed_url: `https://signed.example/${id}` } })
    }
    // The second import's file is one Cloudflare has already.
    if (body.action === 'init' && id === 'new-1') {
      load(db, tablesFirst(DUMP))
      return ok({ status: 'active', at_bookmark: 'b' })
    }
    if (body.action === 'init')
      return ok({ filename: `${id}.sql`, upload_url: `https://signed.example/${id}.sql` })
    if (body.action === 'ingest') {
      load(db, uploads.get(`/${body.filename}`) ?? '')
      if (over.loses) db.run('DELETE FROM seats')
      return ok({ status: 'active', at_bookmark: 'b' })
    }
    // The first import is over before anybody asks.
    return ok(
      id === 'new-0'
        ? { success: false, error: 'Not currently importing anything.' }
        : { status: 'complete' }
    )
  }
  const account: Cloudflare = { accountId: 'a', token: 't', fetch: send, wait: 0 }
  return { account, databases, names, bucket }
}

const LIVE = Object.values(DATABASES)

test('a night is named by its minute, in UTC', () => {
  expect(nightOf(AT)).toBe(NIGHT)
})

test('a dump is read back and counted', async () => {
  expect(await countDump(DUMP)).toEqual({ people: 2, seats: 1 })
  // Its error quotes the dump, and the logs are public.
  await expect(countDump(`${DUMP} Ann's`)).rejects.toThrow('the dump does not load')
  const said = await countDump(`${DUMP} INSERT INTO people VALUES(3,'it"s private"x);`).catch(
    String
  )
  expect(said).not.toContain('private')
})

test('rows may move between the two counts around a dump, never past them', () => {
  expect(wrongTables({ a: 1 }, { a: 2 }, { a: 3 })).toEqual([])
  expect(wrongTables({ a: 3 }, { a: 2 }, { a: 1 })).toEqual([])
  expect(wrongTables({ a: 2 }, { a: 1 })).toEqual(['a'])
  expect(wrongTables({ a: 2, b: 0 }, { a: 2 })).toEqual(['b'])
})

test('every table is made before any row goes in, and nothing else changes', () => {
  const ordered = tablesFirst(DUMP)
  expect(ordered.lastIndexOf('CREATE TABLE')).toBeLessThan(ordered.indexOf('INSERT INTO'))
  const statements = (sql: string) => sql.split(/;\s*/).sort()
  expect(statements(ordered)).toEqual(statements(`PRAGMA defer_foreign_keys=TRUE;${DUMP}`))
  // Somebody's words are never taken for a statement.
  const words = "a; b\n;CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT);\n-- it''s /* ;"
  const db = new Database(':memory:')
  db.run(tablesFirst(`${DUMP}INSERT INTO people VALUES(3,'${words}');`))
  expect(db.query('SELECT name FROM people WHERE id = 3').get()).toEqual({
    name: words.replace("''", "'")
  })
})

describe('copying', () => {
  test('writes each database, then the manifest', async () => {
    const { account, bucket } = pretend()
    const manifest = await copyAll(account, AT)
    expect([...bucket.keys()]).toEqual([
      ...Object.keys(DATABASES).map(name => `${NIGHT}/${name}.sql.gz`),
      `${NIGHT}/manifest.json`
    ])
    expect(manifest.databases['orrey']?.tables).toEqual({ people: 2, seats: 1 })
  })

  test('a dump short of rows is refused, the others are kept, and one of those can still be restored', async () => {
    const short = DUMP.replace(/INSERT INTO "seats".*\n/, '')
    const { account, bucket } = pretend({
      dump: id => (id === DATABASES['su-shared'] ? short : DUMP)
    })
    await expect(copyAll(account, AT)).rejects.toThrow('not copied: su-shared')
    expect([...bucket.keys()]).toEqual([
      `${NIGHT}/orrey.sql.gz`,
      `${NIGHT}/dh-shared.sql.gz`,
      `${NIGHT}/partial.json`
    ])
    expect((await restore(account, 'orrey', undefined, AT)).id).toStartWith('new-')
    await expect(rehearse(account, undefined, AT)).rejects.toThrow(
      'no copy of orrey, su-shared, dh-shared'
    )
    await expect(restore(account, 'su-shared', NIGHT, AT)).rejects.toThrow(
      'has no copy of su-shared'
    )
  })
})

test('an export Cloudflare refuses is not asked for again', async () => {
  const { account } = pretend({ refuses: 'export' })
  await expect(copyAll(account, AT)).rejects.toThrow('not copied: orrey, su-shared, dh-shared')
})

describe('restoring', () => {
  test('a rehearsal clears what one cut off left behind, and nothing else', async () => {
    const { account, databases, names } = pretend()
    await copyAll(account, AT)
    for (const name of ['restore-rehearsal-orrey-1', 'orrey-restored-2026-12-01t0941z']) {
      names.set(name, name)
      databases.set(name, new Database(':memory:'))
    }
    await rehearse(account, undefined, AT)
    expect([...databases.keys()]).toEqual([...LIVE, 'orrey-restored-2026-12-01t0941z'])
  })

  test('an upload that never arrives says so without its signed address', async () => {
    const { account } = pretend({ refuses: 'upload' })
    await copyAll(account, AT)
    await expect(rehearse(account, NIGHT, AT)).rejects.toThrow(
      /^no answer from signed.example \(Error\)$/
    )
  })

  test('a rehearsal restores the newest night and leaves nothing behind', async () => {
    const { account, databases, names, bucket } = pretend()
    await copyAll(account, new Date('2026-12-25T09:41:00Z'))
    await rehearse(account, undefined, AT)
    expect([...names.values()].every(name => name.startsWith('restore-rehearsal-'))).toBe(true)
    expect(names.size).toBe(3)
    expect([...databases.keys()]).toEqual(LIVE)
    expect([...bucket.keys()].at(-1)).toMatch(/^2026-12-25T0941Z\/restored-\d+\.json$/)
  })

  test('a restore makes a new database and leaves the live one alone', async () => {
    const { account, databases } = pretend()
    await copyAll(account, AT)
    const live = databases.get(DATABASES['orrey'] ?? '')
    live?.run('DELETE FROM people')
    const made = await restore(account, 'orrey', NIGHT, AT)
    expect(LIVE).not.toContain(made.id)
    expect(made.name).toBe('orrey-restored-2026-12-26t0941z')
    expect(databases.get(made.id)?.query('SELECT count(*) AS n FROM people').get()).toEqual({
      n: 2
    })
    expect(live?.query('SELECT count(*) AS n FROM people').get()).toEqual({ n: 0 })
  })

  test('a restore that loses rows fails and is taken down', async () => {
    const { account, databases } = pretend({ loses: true })
    await copyAll(account, AT)
    await expect(rehearse(account, NIGHT, AT)).rejects.toThrow(
      'orrey: restored with other rows in seats'
    )
    expect([...databases.keys()]).toEqual(LIVE)
  })

  test('a changed file, an unknown database and a missing night are refused', async () => {
    const { account, bucket } = pretend()
    await expect(rehearse(account, undefined, AT)).rejects.toThrow('in the last 30 days')
    await copyAll(account, AT)
    bucket.set(`${NIGHT}/orrey.sql.gz`, new Uint8Array([1]))
    await expect(restore(account, 'orrey', NIGHT, AT)).rejects.toThrow(
      'not the file that was saved'
    )
    await expect(restore(account, 'toString', NIGHT, AT)).rejects.toThrow('which database?')
  })
})
