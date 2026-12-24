/**
 * The D1 harness: a site's database for a test, `bun:sqlite` in memory with
 * its migrations applied, behind both {@link Sql} and D1's own statement API.
 * Bun only; never import it from Worker code.
 */

import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SIGN_IN_SQL } from './migrations'
import { SIGN_IN_TABLES, type SignInTables, signInTables } from '../auth/store'
import type { RoomRow, RoomSql, RoomValue } from '../kith/rooms/sql'
import type { D1Like, D1Statement, Sql, SqlValue } from './sql'

type Binding = string | number | bigint | boolean | null | Uint8Array

interface TestStatement extends D1Statement {
  runNow(): unknown
}

function statement(db: Database, query: string, values: Binding[] = []): TestStatement {
  return {
    runNow: () => db.query(query).run(...values),
    bind: (...next) => statement(db, query, next as Binding[]),
    first: async <T>() => (db.query(query).get(...values) as T | null) ?? null,
    all: async <T>() => ({ results: db.query(query).all(...values) as T[] }),
    run: async () => db.query(query).run(...values)
  }
}

/** A test database: {@link Sql} and {@link D1Like} over one in-memory SQLite. */
export interface TestDatabase extends Sql, D1Like {
  sqlite: Database
}

export interface TestDatabaseOptions {
  /** A folder of `*.sql` migrations, applied in name order. */
  migrations?: string | undefined
  /** SQL run after them, e.g. {@link SIGN_IN_SQL}. Default: `SIGN_IN_SQL` when no folder is given. */
  sql?: readonly string[] | undefined
}

/** A fresh in-memory database with the site's migrations (or sign-in's tables) applied. */
export function testDatabase(options: TestDatabaseOptions = {}): TestDatabase {
  const sqlite = new Database(':memory:')
  sqlite.exec('pragma foreign_keys = on')
  if (options.migrations !== undefined) {
    for (const file of readdirSync(options.migrations)
      .filter(f => f.endsWith('.sql'))
      .sort())
      sqlite.exec(readFileSync(join(options.migrations, file), 'utf8'))
  }
  for (const text of options.sql ?? (options.migrations === undefined ? [SIGN_IN_SQL] : []))
    sqlite.exec(text)
  return {
    sqlite,
    async run(query, ...bindings) {
      sqlite.query(query).run(...bindings)
    },
    async first<Row>(query: string, ...bindings: SqlValue[]) {
      return (sqlite.query(query).get(...bindings) as Row | null) ?? null
    },
    async all<Row>(query: string, ...bindings: SqlValue[]) {
      return sqlite.query(query).all(...bindings) as Row[]
    },
    prepare: query => statement(sqlite, query),
    async batch(statements) {
      // Synchronous, as D1 runs a batch: no other write lands inside it.
      const results: unknown[] = []
      sqlite.exec('BEGIN')
      try {
        for (const s of statements) results.push((s as TestStatement).runNow())
        sqlite.exec('COMMIT')
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
      return results
    }
  }
}

/** Accounts as sign-in saves them, for a test that starts signed in. */
export function seedAccounts(
  db: TestDatabase,
  ...accounts: { accountId: string; discordId: string; name?: string | null }[]
): void {
  seedAccountsIn(db, SIGN_IN_TABLES, ...accounts)
}

/**
 * {@link seedAccounts}, into a site's own accounts table (`AuthConfig.tables`).
 * @internal
 */
export function seedAccountsIn(
  db: TestDatabase,
  tables: SignInTables,
  ...accounts: { accountId: string; discordId: string; name?: string | null }[]
): void {
  const { accounts: table } = signInTables(tables)
  for (const a of accounts)
    db.sqlite
      .query(
        `insert into ${table} (account_id, discord_id, name, created_at, updated_at)
         values (?, ?, ?, 0, 0)`
      )
      .run(a.accountId, a.discordId, a.name ?? null)
}

/**
 * A room's SQL over an in-memory `bun:sqlite` database, as Durable Object
 * storage answers it: foreign keys enforced, as they are there.
 */
export function testRoomSql(db: Database = new Database(':memory:', { strict: true })): RoomSql {
  db.exec('pragma foreign_keys = on')
  return {
    exec: <Row extends RoomRow>(query: string, ...bindings: RoomValue[]): Row[] => {
      // Durable Object storage runs every statement in a string and answers the last one's rows;
      // bun:sqlite's query runs only the first.
      const tail = lastStatement(query)
      if (tail === undefined) return db.query(query).all(...bindings) as Row[]
      if (bindings.length > 0)
        throw new Error('testRoomSql: bind values to one statement at a time')
      // A trigger's body holds semicolons of its own: run the string whole.
      if (/\bcreate\s+(temp\s+|temporary\s+)?trigger\b/i.test(query)) {
        db.run(query)
        return []
      }
      db.run(query.slice(0, tail.at))
      return db.query(tail.text).all() as Row[]
    },
    transaction: fn => db.transaction(fn)()
  }
}

/**
 * The statement after a string's last top-level semicolon, and where it
 * starts, when there is more than one statement; semicolons in strings,
 * quoted names and comments do not count.
 */
function lastStatement(query: string): { text: string; at: number } | undefined {
  const lexer =
    /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\/|;/g
  const code = (piece: string): string => piece.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').trim()
  const cuts: number[] = []
  for (const match of query.matchAll(lexer)) if (match[0] === ';') cuts.push(match.index + 1)
  const pieces = cuts
    .map((cut, i) => query.slice(cuts[i - 1] ?? 0, cut))
    .concat(query.slice(cuts.at(-1) ?? 0))
  const filled = pieces
    .map((piece, i) => ({ piece, at: cuts[i - 1] ?? 0 }))
    .filter(p => code(p.piece.replace(/;$/, '')) !== '')
  const last = filled.at(-1)
  if (filled.length < 2 || last === undefined) return undefined
  return { text: last.piece.trim().replace(/;$/, ''), at: last.at }
}
