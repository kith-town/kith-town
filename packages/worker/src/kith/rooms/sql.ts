/**
 * The slice of SQLite a room uses, so a room's rules are plain TypeScript:
 * Durable Object storage in the Worker ({@link storageSql}), `bun:sqlite` in
 * tests (`testRoomSql` from `@kithtown/worker/d1/testing`).
 */

export type RoomValue = string | number | null

export type RoomRow = Record<string, RoomValue>

export interface RoomSql {
  /** Runs one statement and answers its rows. */
  exec<Row extends RoomRow = RoomRow>(query: string, ...bindings: RoomValue[]): Row[]
  /** Runs `fn` atomically: all of its writes, or none when it throws. */
  transaction<T>(fn: () => T): T
}

/** The slice of `DurableObjectStorage` {@link storageSql} reads. */
export interface RoomStorage {
  sql: { exec(query: string, ...bindings: RoomValue[]): { toArray(): unknown[] } }
  transactionSync<T>(fn: () => T): T
}

/** A Durable Object's SQLite storage as {@link RoomSql}. */
export function storageSql(storage: RoomStorage): RoomSql {
  return {
    exec: <Row extends RoomRow>(query: string, ...bindings: RoomValue[]) =>
      storage.sql.exec(query, ...bindings).toArray() as Row[],
    transaction: fn => storage.transactionSync(fn)
  }
}

/** A room's schema: step N (from 1) is the statements that take it from N-1 to N. */
export type RoomMigrations = readonly (readonly string[])[]

/** The schema version `migrateRoom` recorded: 0 for a room never migrated. */
export function roomSchema(sql: RoomSql): number {
  const marker = sql.exec(
    "select 1 from sqlite_master where type = 'table' and name = 'room_schema'"
  )
  if (marker.length === 0) return 0
  return sql.exec<{ version: number }>('select version from room_schema')[0]?.version ?? 0
}

/**
 * Brings a room's storage up to `steps`, each step in its own transaction,
 * and answers the version it is at. When a step throws, the steps before it
 * stay applied and recorded, so the next open resumes at the failed step. A room whose stored version is newer than
 * the code (a rollback past a migration) refuses to open rather than write
 * under a schema it does not know.
 */
export function migrateRoom(sql: RoomSql, steps: RoomMigrations): number {
  sql.exec('create table if not exists room_schema (version integer not null)')
  const from = roomSchema(sql)
  if (from > steps.length)
    throw new Error(`room schema ${from} is newer than this build’s ${steps.length}`)
  for (const [index, statements] of steps.entries()) {
    if (index < from) continue
    sql.transaction(() => {
      for (const statement of statements) sql.exec(statement)
      sql.exec('delete from room_schema')
      sql.exec('insert into room_schema (version) values (?)', index + 1)
    })
  }
  return steps.length
}
