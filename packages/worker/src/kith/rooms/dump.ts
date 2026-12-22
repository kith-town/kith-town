/**
 * A room's whole storage as plain JSON, and back: a nightly backup writes one
 * dump per room (to R2, say), and an admin's restore loads one into its room
 * again. Durable Objects keep 30 days of their own recovery; dumps outlast it.
 */

import type { RoomRow, RoomSql, RoomValue } from './sql'
import { roomSchema } from './sql'

/** Every row of every table a room keeps, at the schema it was taken at. */
export interface RoomDump {
  format: 1
  schema: number
  tables: Record<string, RoomRow[]>
  /** The highest id each `autoincrement` table has handed out, so a restore never reuses one. */
  sequences?: Record<string, number> | undefined
}

/**
 * The room's own tables: not SQLite's, not workerd's, not the schema marker
 * `migrateRoom` keeps. A room with triggers or virtual tables is refused: a
 * restore would fire the triggers again and leave the indexes stale, so such
 * a room needs a dump of its own.
 */
function roomTables(sql: RoomSql): string[] {
  const items = sql.exec<{ type: string; name: string; sql: string | null }>(
    `select type, name, sql from sqlite_master
     where type in ('table', 'trigger')
       and substr(name, 1, 7) <> 'sqlite_' and substr(name, 1, 4) <> '_cf_'
       and name <> 'room_schema'
     order by name`
  )
  const odd = items.filter(
    item => item.type === 'trigger' || /^\s*create\s+virtual\s/i.test(item.sql ?? '')
  )
  if (odd.length > 0) {
    throw new Error(
      `room dumps keep plain tables only; this room has ${odd.map(item => item.name).join(', ')}`
    )
  }
  return items.map(item => item.name)
}

const quoted = (name: string): string => `"${name.replaceAll('"', '""')}"`

/** A table's stored columns: generated ones are left out, as SQLite refuses writes to them. */
function storedColumns(sql: RoomSql, table: string): string[] {
  return sql
    .exec<{ name: string; hidden: number }>(`pragma table_xinfo(${quoted(table)})`)
    .filter(column => column.hidden === 0)
    .map(column => column.name)
}

/**
 * A cell JSON keeps: text, null or a finite number. A blob is refused, and so
 * is an integer past 2^53, which `stored` (SQLite's `typeof`) says was rounded
 * on its way out; a real that large is kept, as it is exact.
 */
function plainCell(table: string, column: string, value: unknown, stored?: unknown): RoomValue {
  if (value === null || typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (stored !== 'integer' || Number.isSafeInteger(value)) return value
  }
  throw new Error(`room table ${table} column ${column} holds a value a dump cannot keep`)
}

/** The `sqlite_sequence` rows of the room's tables. */
function sequencesOf(sql: RoomSql, tables: readonly string[]): Record<string, number> {
  const exists = sql.exec("select 1 from sqlite_master where name = 'sqlite_sequence'")
  if (exists.length === 0) return {}
  return Object.fromEntries(
    sql
      .exec<{ name: string; seq: number }>('select name, seq from sqlite_sequence order by name')
      .filter(row => tables.includes(row.name))
      .map(row => [row.name, row.seq])
  )
}

/** Whether the room keeps no rows at all: a name nobody has used yet. */
export function isEmptyDump(dump: RoomDump): boolean {
  return (
    Object.values(dump.tables).every(rows => rows.length === 0) &&
    Object.keys(dump.sequences ?? {}).length === 0
  )
}

/**
 * The room's storage now, at the schema `migrateRoom` recorded, in one read.
 * Throws on a cell JSON would not keep (a blob, an integer past 2^53). A table
 * without an integer primary key gets new rowids on restore: give one to any
 * table whose rowid matters.
 */
export function dumpRoom(sql: RoomSql): RoomDump {
  return sql.transaction(() => {
    const tables = roomTables(sql)
    return {
      format: 1 as const,
      schema: roomSchema(sql),
      tables: Object.fromEntries(
        tables.map(table => {
          const columns = storedColumns(sql, table)
          // Each value and its storage class under positional aliases, whatever the columns are named.
          const select = columns.flatMap((column, i) => [
            `${quoted(column)} as c${i}`,
            `typeof(${quoted(column)}) as t${i}`
          ])
          const rows = sql.exec(`select ${select.join(', ')} from ${quoted(table)}`)
          return [
            table,
            rows.map(row =>
              Object.fromEntries(
                columns.map((column, i) => [
                  column,
                  plainCell(table, column, row[`c${i}`] ?? null, row[`t${i}`])
                ])
              )
            )
          ]
        })
      ),
      sequences: sequencesOf(sql, tables)
    }
  })
}

/**
 * Replace the room's storage with `dump`, all of it or none. A dump from
 * another schema than the room's is refused, as is one naming a table this
 * room does not have: restoring across a migration is a code change, not a
 * restore. Foreign keys are checked once, at the end.
 */
export function loadRoom(sql: RoomSql, dump: RoomDump): void {
  if (dump.format !== 1) throw new Error(`room dump format ${String(dump.format)} is not 1`)
  sql.transaction(() => {
    const schema = roomSchema(sql)
    if (dump.schema !== schema) {
      throw new Error(`room dump is at schema ${dump.schema}, the room at ${schema}`)
    }
    const tables = roomTables(sql)
    const unknown = Object.keys(dump.tables).filter(table => !tables.includes(table))
    if (unknown.length > 0) throw new Error(`room dump names unknown tables: ${unknown.join(', ')}`)
    for (const [table, rows] of Object.entries(dump.tables)) {
      const plain = (row: unknown): boolean =>
        typeof row === 'object' && row !== null && !Array.isArray(row)
      if (!Array.isArray(rows) || !rows.every(plain))
        throw new Error(`room dump table ${table} is not a list of rows`)
    }
    sql.exec('pragma defer_foreign_keys = on')
    for (const table of tables) sql.exec(`delete from ${quoted(table)}`)
    for (const table of tables) {
      const rows = Object.hasOwn(dump.tables, table) ? (dump.tables[table] ?? []) : []
      for (const row of rows) {
        const columns = Object.keys(row)
        if (columns.length === 0) {
          sql.exec(`insert into ${quoted(table)} default values`)
          continue
        }
        sql.exec(
          `insert into ${quoted(table)} (${columns.map(quoted).join(', ')}) values (${columns.map(() => '?').join(', ')})`,
          ...columns.map(column => plainCell(table, column, row[column] ?? null))
        )
      }
    }
    const sequences = dump.sequences ?? {}
    for (const [table, seq] of Object.entries(sequences)) {
      if (!tables.includes(table) || !Number.isSafeInteger(seq)) continue
      // Inserting just made the row; raise it to the dumped high-water mark. Durable Object
      // storage allows writes to sqlite_sequence (checked on workerd).
      sql.exec('update sqlite_sequence set seq = max(seq, ?) where name = ?', seq, table)
      if (sql.exec('select 1 from sqlite_sequence where name = ?', table).length === 0)
        sql.exec('insert into sqlite_sequence (name, seq) values (?, ?)', table, seq)
    }
  })
}
