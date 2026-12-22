import { afterEach, describe, expect, test } from 'bun:test'
import { testRoomSql } from '@kithtown/worker/d1/testing'
import {
  acceptSocket,
  CLOSE,
  dumpRoom,
  isEmptyDump,
  isHere,
  loadRoom,
  MEMBER_HEADER,
  migrateRoom,
  presentMembers,
  RoomHub,
  type RoomMigrations,
  type RoomSocket,
  type RoomState,
  readMessage,
  roomSchema,
  storageSql,
  toRoom
} from '@kithtown/worker/kith/rooms'

// An invented game: a lantern-lit table where each seat keeps a candle count.
const STEPS: RoomMigrations = [
  ['create table seats (member text primary key, candles integer not null)'],
  ['create table log (id integer primary key, line text not null)']
]

describe('migrateRoom', () => {
  test('runs each step once and records the version', () => {
    const sql = testRoomSql()
    expect(migrateRoom(sql, STEPS)).toBe(2)
    expect(migrateRoom(sql, STEPS)).toBe(2)
    expect(sql.exec('select version from room_schema')).toEqual([{ version: 2 }])
  })

  test('picks up from the stored version', () => {
    const sql = testRoomSql()
    migrateRoom(sql, STEPS.slice(0, 1))
    sql.exec('insert into seats values (?, ?)', 'ash', 3)
    migrateRoom(sql, STEPS)
    expect(sql.exec('select * from seats')).toEqual([{ member: 'ash', candles: 3 }])
    expect(sql.exec('select count(*) as n from log')).toEqual([{ n: 0 }])
  })

  test('a failing step leaves the room at the last good version', () => {
    const sql = testRoomSql()
    expect(() => migrateRoom(sql, [...STEPS, ['create table x (a)', 'not sql']])).toThrow()
    expect(sql.exec('select version from room_schema')).toEqual([{ version: 2 }])
    expect(sql.exec("select name from sqlite_master where name = 'x'")).toEqual([])
  })

  test('refuses a room newer than the build', () => {
    const sql = testRoomSql()
    migrateRoom(sql, STEPS)
    expect(() => migrateRoom(sql, STEPS.slice(0, 1))).toThrow(/newer/)
  })
})

describe('storageSql', () => {
  test('adapts Durable Object storage', () => {
    const calls: unknown[][] = []
    const sql = storageSql({
      sql: {
        exec: (query, ...bindings) => {
          calls.push([query, ...bindings])
          return { toArray: () => [{ a: 1 }] }
        }
      },
      transactionSync: fn => fn()
    })
    expect(sql.exec('select ?', 1)).toEqual([{ a: 1 }])
    expect(sql.transaction(() => 'done')).toBe('done')
    expect(calls).toEqual([['select ?', 1]])
  })
})

describe('dumpRoom and loadRoom', () => {
  const seeded = (): ReturnType<typeof testRoomSql> => {
    const sql = testRoomSql()
    migrateRoom(sql, STEPS)
    sql.exec('insert into seats values (?, ?), (?, ?)', 'ash', 3, 'birch', 0)
    sql.exec('insert into log (line) values (?)', 'The lantern is lit.')
    return sql
  }

  test('round-trips every table but the schema marker', () => {
    const dump = dumpRoom(seeded())
    expect(dump.format).toBe(1)
    expect(Object.keys(dump.tables)).toEqual(['log', 'seats'])
    const fresh = testRoomSql()
    migrateRoom(fresh, STEPS)
    fresh.exec('insert into seats values (?, ?)', 'cedar', 9)
    loadRoom(fresh, JSON.parse(JSON.stringify(dump)))
    expect(dumpRoom(fresh)).toEqual(dump)
    expect(isEmptyDump(dump)).toBe(false)
  })

  test('a new room dumps empty', () => {
    const sql = testRoomSql()
    migrateRoom(sql, STEPS)
    expect(isEmptyDump(dumpRoom(sql))).toBe(true)
  })

  test('refuses another schema or an unknown table', () => {
    const sql = seeded()
    const dump = dumpRoom(sql)
    expect(() => loadRoom(sql, { ...dump, schema: 1 })).toThrow(/schema 1, the room at 2/)
    expect(() => loadRoom(sql, { ...dump, tables: { ...dump.tables, ghosts: [] } })).toThrow(
      /ghosts/
    )
  })

  test('a bad row loads nothing', () => {
    const sql = seeded()
    const before = dumpRoom(sql)
    const bad = { ...before, tables: { ...before.tables, seats: [{ member: 'ash', nope: 1 }] } }
    expect(() => loadRoom(sql, bad)).toThrow()
    expect(dumpRoom(sql)).toEqual(before)
  })
})

describe('dumps and the schema', () => {
  test('a room never migrated is at schema 0', () => {
    const sql = testRoomSql()
    expect(roomSchema(sql)).toBe(0)
    expect(dumpRoom(sql)).toEqual({ format: 1, schema: 0, tables: {}, sequences: {} })
  })

  test('restores tables whose foreign keys point at a later table', () => {
    const sql = testRoomSql()
    migrateRoom(sql, [
      [
        'create table wicks (id integer primary key)',
        'create table candles (id integer primary key, wick integer not null references wicks(id))'
      ]
    ])
    sql.exec('insert into wicks (id) values (1)')
    sql.exec('insert into candles (id, wick) values (1, 1)')
    const dump = dumpRoom(sql)
    loadRoom(sql, dump)
    expect(dumpRoom(sql)).toEqual(dump)
    const broken = { ...dump, tables: { ...dump.tables, wicks: [] } }
    expect(() => loadRoom(sql, broken)).toThrow()
    expect(dumpRoom(sql)).toEqual(dump)
  })

  test('refuses cells JSON would not keep, keeps large reals', () => {
    const sql = testRoomSql()
    migrateRoom(sql, [['create table charms (id integer primary key, glyph blob, weight real)']])
    sql.exec('insert into charms (id, weight) values (1, 1e20)')
    expect(dumpRoom(sql).tables.charms).toEqual([{ id: 1, glyph: null, weight: 1e20 }])
    sql.exec("insert into charms (id, glyph) values (2, x'0102')")
    expect(() => dumpRoom(sql)).toThrow(/charms column glyph/)
  })

  test('refuses rooms with triggers or virtual tables', () => {
    const withTrigger = testRoomSql()
    migrateRoom(withTrigger, [
      [
        'create table a (id integer primary key)',
        'create table log (id integer primary key)',
        'create trigger a_log after insert on a begin insert into log (id) values (new.id); end'
      ]
    ])
    expect(() => dumpRoom(withTrigger)).toThrow(/a_log/)
    expect(() => loadRoom(withTrigger, { format: 1, schema: 1, tables: {} })).toThrow(/a_log/)
    const withSearch = testRoomSql()
    migrateRoom(withSearch, [['create virtual table notes using fts5(line)']])
    expect(() => dumpRoom(withSearch)).toThrow(/notes/)
  })

  test('leaves generated columns out and restores rows of defaults', () => {
    const sql = testRoomSql()
    migrateRoom(sql, [
      [
        'create table wax (id integer primary key, x integer, y integer generated always as (x * 2)); create table drips (id integer primary key, n integer default 7)'
      ]
    ])
    sql.exec('insert into wax (id, x) values (1, 2)')
    const dump = dumpRoom(sql)
    expect(dump.tables.wax).toEqual([{ id: 1, x: 2 }])
    loadRoom(sql, { ...dump, tables: { ...dump.tables, drips: [{}] } })
    expect(sql.exec('select * from wax')).toEqual([{ id: 1, x: 2, y: 4 }])
    expect(sql.exec('select n from drips')).toEqual([{ n: 7 }])
  })

  test('keeps autoincrement high-water marks and refuses unsafe integers', () => {
    const sql = testRoomSql()
    migrateRoom(sql, [['create table tapers (id integer primary key autoincrement, n integer)']])
    sql.exec('insert into tapers (n) values (1), (2)')
    sql.exec('delete from tapers where id = 2')
    const dump = dumpRoom(sql)
    expect(dump.sequences).toEqual({ tapers: 2 })
    expect(isEmptyDump({ ...dump, tables: { tapers: [] } })).toBe(false)
    const fresh = testRoomSql()
    migrateRoom(fresh, [['create table tapers (id integer primary key autoincrement, n integer)']])
    loadRoom(fresh, JSON.parse(JSON.stringify(dump)))
    fresh.exec('insert into tapers (n) values (3)')
    expect(fresh.exec('select id from tapers order by id')).toEqual([{ id: 1 }, { id: 3 }])
    sql.exec('insert into tapers (n) values (?)', 2 ** 60)
    expect(() => dumpRoom(sql)).toThrow(/tapers column n/)
  })

  test('the test harness reads a semicolon inside text as text', () => {
    const sql = testRoomSql()
    expect(sql.exec("select 'a; b' as x")).toEqual([{ x: 'a; b' }])
    expect(sql.exec('select 1 as "x;y"; /* note */')).toEqual([{ 'x;y': 1 }])
    expect(() => sql.exec('select ?; select 2', 1)).toThrow(/one statement/)
    expect(sql.exec("create table a (x); -- don't\ncreate table b (y); -- won't")).toEqual([])
    expect(sql.exec('insert into b values (1); select * from b')).toEqual([{ y: 1 }])
    expect(sql.exec('create table x (y); -- read\nselect 1 as one')).toEqual([{ one: 1 }])
    expect(sql.exec('create table [a;b] (x); select 1 as one')).toEqual([{ one: 1 }])
    expect(sql.exec('insert into x values (3) returning y; select y from x')).toEqual([{ y: 3 }])
    expect(sql.exec('insert into x values (4); insert into x values (5) returning y')).toEqual([
      { y: 5 }
    ])
    expect(sql.exec("insert into b values (2); select y, '--' as z from b where y = 2")).toEqual([
      { y: 2, z: '--' }
    ])
  })

  test('refuses rounded integers whatever the declared type, keeps exact reals', () => {
    const sql = testRoomSql()
    migrateRoom(sql, [['create table c (id integer primary key, v numeric, w, s int)']])
    sql.exec('insert into c (id, s) values (1, 1e20)')
    expect(dumpRoom(sql).tables.c).toEqual([{ id: 1, v: null, w: null, s: 1e20 }])
    sql.exec('insert into c (id, w) values (2, 1152921504606846977)')
    expect(() => dumpRoom(sql)).toThrow(/c column w/)
  })

  test('keeps columns named like numbers in their place', () => {
    const sql = testRoomSql()
    migrateRoom(sql, [['create table t (id integer primary key, "2" text, "typeof(""id"")" text)']])
    sql.exec('insert into t values (1, ?, ?)', 'a', 'b')
    const dump = dumpRoom(sql)
    expect(dump.tables.t).toEqual([{ id: 1, '2': 'a', 'typeof("id")': 'b' }])
    loadRoom(sql, dump)
    expect(dumpRoom(sql)).toEqual(dump)
  })

  test('refuses a malformed dump before touching the room', () => {
    const sql = testRoomSql()
    migrateRoom(sql, STEPS)
    sql.exec('insert into seats values (?, ?)', 'ash', 1)
    const bad = { format: 1, schema: 2, tables: { seats: {} } } as never
    expect(() => loadRoom(sql, bad)).toThrow(/seats is not a list/)
    expect(() =>
      loadRoom(sql, { format: 1, schema: 2, tables: { seats: [null] } } as never)
    ).toThrow(/seats/)
    expect(sql.exec('select * from seats')).toEqual([{ member: 'ash', candles: 1 }])
  })

  test('a room table named like an object key can be left out of a dump', () => {
    const sql = testRoomSql()
    migrateRoom(sql, [['create table "constructor" (id integer primary key)']])
    sql.exec('insert into "constructor" (id) values (1)')
    loadRoom(sql, { format: 1, schema: 1, tables: {} })
    expect(dumpRoom(sql).tables).toEqual({ constructor: [] })
  })
})

describe('presence', () => {
  test('isHere reads the attachment', () => {
    expect(isHere({ here: true })).toBe(true)
    expect(isHere({ here: false })).toBe(false)
    expect(isHere(null)).toBe(false)
    expect(isHere(undefined)).toBe(false)
  })

  test('presentMembers dedupes, sorts and skips watchers', () => {
    expect(
      presentMembers([
        { member: 'birch', here: true },
        { member: 'ash', here: true },
        { member: 'birch', here: true },
        { member: 'cedar', here: false },
        { member: undefined, here: true }
      ])
    ).toEqual(['ash', 'birch'])
  })
})

class FakeSocket implements RoomSocket {
  readyState = 1
  sent: string[] = []
  closed: [number | undefined, string | undefined] | undefined
  constructor(readonly name: string) {}
  send(message: string): void {
    if (this.readyState !== 1) throw new Error('closed')
    this.sent.push(message)
  }
  close(code?: number, reason?: string): void {
    if (this.closed) throw new Error('already closing')
    this.closed = [code, reason]
    this.readyState = 2
  }
}

class FakeState implements RoomState<FakeSocket> {
  sockets: [FakeSocket, string[]][] = []
  getWebSockets(tag?: string): FakeSocket[] {
    return this.sockets.filter(([, tags]) => tag === undefined || tags.includes(tag)).map(s => s[0])
  }
  getTags(ws: FakeSocket): string[] {
    return this.sockets.find(([s]) => s === ws)?.[1] ?? []
  }
  acceptWebSocket(ws: FakeSocket, tags: string[] = []): void {
    this.sockets.push([ws, tags])
  }
}

const hubWith = (
  ...members: (string | undefined)[]
): { hub: RoomHub<FakeSocket>; state: FakeState; ws: FakeSocket[] } => {
  const state = new FakeState()
  const ws = members.map((member, i) => {
    const socket = new FakeSocket(`s${i}`)
    state.acceptWebSocket(socket, member === undefined ? [] : [member])
    return socket
  })
  return { hub: new RoomHub(state), state, ws }
}

describe('RoomHub', () => {
  test('online skips closing sockets and the one going', () => {
    const { hub, ws } = hubWith('ash', 'birch', 'cedar', undefined)
    const [, birch, cedar] = ws as [FakeSocket, FakeSocket, FakeSocket]
    cedar.readyState = 3
    expect([...hub.online()].sort()).toEqual(['ash', 'birch'])
    expect([...hub.online(birch)]).toEqual(['ash'])
  })

  test('snapshotEach builds each view once and closes the removed', () => {
    const { hub, ws } = hubWith('ash', 'ash', 'birch')
    const built: string[] = []
    hub.snapshotEach(member => {
      built.push(member)
      return member === 'birch' ? null : { candles: 3 }
    })
    expect(built).toEqual(['ash', 'birch'])
    expect(ws[0]?.sent).toEqual(['{"candles":3}'])
    expect(ws[1]?.sent).toEqual(['{"candles":3}'])
    expect(ws[2]?.closed).toEqual([CLOSE.removed, 'Removed'])
  })

  test('snapshotEach sends nothing when a view cannot be built', () => {
    const { hub, ws } = hubWith('ash', 'birch')
    expect(() => hub.snapshotEach(member => (member === 'birch' ? { n: 1n } : {}))).toThrow()
    expect(ws.map(w => w.sent)).toEqual([[], []])
  })

  test('snapshotEach removes only on null', () => {
    const { hub, ws } = hubWith('ash')
    hub.snapshotEach(() => undefined)
    expect(ws[0]?.closed).toBeUndefined()
    expect(ws[0]?.sent).toEqual([])
    hub.sendEach([undefined, { type: 'lit' }])
    expect(ws[0]?.sent).toEqual(['{"type":"lit"}'])
  })

  test('sendEach sends to those who hear, never throwing on a closing socket', () => {
    const { hub, ws } = hubWith('ash', 'birch')
    const ash = ws[0] as FakeSocket
    ash.send = () => {
      throw new Error('closing')
    }
    hub.sendEach([{ type: 'lit' }, { type: 'out' }], member => member !== 'cedar')
    expect(ws[1]?.sent).toEqual(['{"type":"lit"}', '{"type":"out"}'])
    hub.sendEach([{ type: 'hush' }], member => member === 'ash')
    expect(ws[1]?.sent).toHaveLength(2)
  })

  test('close and closeGone', () => {
    const { hub, ws } = hubWith('ash', 'birch', undefined)
    hub.close(CLOSE.roomClosed, 'Closed', 'ash')
    expect(ws[0]?.closed).toEqual([CLOSE.roomClosed, 'Closed'])
    expect(ws[1]?.closed).toBeUndefined()
    hub.closeGone(member => member === 'ash')
    expect(ws[1]?.closed).toEqual([CLOSE.gone, 'Gone'])
    expect(ws[2]?.closed).toEqual([CLOSE.gone, 'Gone'])
  })
})

describe('toRoom', () => {
  test('overwrites whatever member the browser sent', () => {
    const request = new Request('https://lantern.example/room/1', {
      headers: { [MEMBER_HEADER]: 'someone-else', upgrade: 'websocket' }
    })
    const forwarded = toRoom(request, ' Zoë ')
    expect(forwarded.headers.get(MEMBER_HEADER)).toBe('%20Zo%C3%AB%20')
    expect(forwarded.headers.get('upgrade')).toBe('websocket')
    expect(request.headers.get(MEMBER_HEADER)).toBe('someone-else')
  })
})

describe('acceptSocket', () => {
  const RealResponse = globalThis.Response
  afterEach(() => {
    globalThis.Response = RealResponse
  })

  const ask = (headers: Record<string, string>): Request =>
    new Request('https://room/', { headers })
  const options = {
    protocol: 'lantern.v1',
    mayEnter: (member: string) => member !== 'cedar',
    pair: (): [FakeSocket, FakeSocket] => [new FakeSocket('client'), new FakeSocket('server')]
  }
  const good = { upgrade: 'websocket', [MEMBER_HEADER]: 'ash' }

  test('refuses without an upgrade, member, protocol or entry', () => {
    const state = new FakeState()
    expect(acceptSocket(state, ask({ [MEMBER_HEADER]: 'ash' }), options).status).toBe(426)
    expect(acceptSocket(state, ask({ upgrade: 'websocket' }), options).status).toBe(401)
    expect(acceptSocket(state, ask(good), options).status).toBe(400)
    expect(
      acceptSocket(
        state,
        ask({ ...good, [MEMBER_HEADER]: 'cedar', 'sec-websocket-protocol': 'lantern.v1' }),
        options
      ).status
    ).toBe(403)
    expect(
      acceptSocket(
        state,
        ask({
          ...good,
          [MEMBER_HEADER]: encodeURIComponent('é'.repeat(200)),
          'sec-websocket-protocol': 'lantern.v1'
        }),
        options
      ).status
    ).toBe(400)
    expect(acceptSocket(state, ask({ ...good, [MEMBER_HEADER]: '%E0%A4%A' }), options).status).toBe(
      401
    )
    expect(state.sockets).toEqual([])
  })

  test('accepts and tags the server end', () => {
    // Bun's Response refuses 101; workerd allows it with a webSocket.
    const made: [unknown, ResponseInit | undefined][] = []
    globalThis.Response = class {
      readonly status: number
      constructor(body: unknown, init?: ResponseInit) {
        made.push([body, init])
        this.status = init?.status ?? 200
      }
    } as unknown as typeof Response
    const state = new FakeState()
    const response = acceptSocket(
      state,
      ask({ ...good, 'sec-websocket-protocol': 'other, lantern.v1' }),
      options
    )
    expect(response.status).toBe(101)
    expect(state.sockets.map(([ws, tags]) => [ws.name, tags])).toEqual([['server', ['ash']]])
    acceptSocket(
      state,
      toRoom(ask({ upgrade: 'websocket', 'sec-websocket-protocol': 'lantern.v1' }), ' Zoë '),
      options
    )
    expect(state.sockets[1]?.[1]).toEqual([' Zoë '])
    const init = made[0]?.[1] as { headers: Record<string, string>; webSocket: FakeSocket }
    expect(init.headers['sec-websocket-protocol']).toBe('lantern.v1')
    expect(init.webSocket.name).toBe('client')
  })
})

describe('readMessage', () => {
  test('answers typed JSON objects only', () => {
    expect(readMessage('{"type":"light","seat":1}')).toEqual({ type: 'light', seat: 1 } as never)
    expect(readMessage('{"seat":1}')).toBeNull()
    expect(readMessage('[1]')).toBeNull()
    expect(readMessage('null')).toBeNull()
    expect(readMessage('nope')).toBeNull()
    expect(readMessage(new ArrayBuffer(4))).toBeNull()
  })

  test('refuses messages over the byte cap, counting UTF-8 bytes', () => {
    const wide = `{"type":"${'é'.repeat(10)}"}`
    expect(readMessage(wide, wide.length + 9)).toBeNull()
    expect(readMessage(wide, wide.length + 10)).not.toBeNull()
    expect(readMessage(`{"type":"${'a'.repeat(20)}"}`, 10)).toBeNull()
  })
})
