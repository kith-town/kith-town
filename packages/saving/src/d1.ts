/**
 * What an account saves as whole JSON bodies in a D1 table of its own, kept by ops, under
 * `/api/<list>/`:
 *
 *   - `GET` answers `{ <list>, deleted }`: every saved body, and the ids deleted on some device,
 *     so this one drops its copy.
 *   - `POST { ops }` applies a batch, all or none, and answers `{ items }`, each as it now stands.
 *     An op made on an older copy is answered 412 with the newer one, for its page to merge.
 *   - `DELETE <id>/`: gone, for every device.
 *   - `GET <id>/gm-edits/` answers `{ edits }`: what the GM of its campaign changed on it.
 *
 * `handleGmEdit` is that GM's own door to one item, at whatever address the site gives it.
 *
 * A row's `updated_at` names the copy: it is the body's own `updatedAt`, and every writer, a bot
 * or a page from before this included, gives a later one and writes only over the copy it read.
 * Each op goes into `saved_ops` in the same transaction as the body it leaves.
 */
import { applyBatch, type BatchResult } from './batch'
import { entityLog, type LogRow } from './history'
import { valueAt, withValueAt } from './merge'
import { type Body, createApplyOp, fieldsOf, type Op, type OpInput, patched, type Unit } from './op'
import { FOR_ACCOUNT, GM_EDIT, GM_EDITS, SAVED } from './wire'

export { type GmEdited, gmEdited } from './gm-edited'

/** One D1 statement, and the slice of a binding this uses. */
export interface D1Statement {
  bind(...values: unknown[]): D1Statement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>
}
export interface D1Like {
  prepare(query: string): D1Statement
  /** Every statement in one transaction: all or none. */
  batch(statements: D1Statement[]): Promise<unknown[]>
}

/** The log of one or more lists, in a site's own migration, after its `accounts` table. */
export const SAVED_OPS_SQL = `-- Every saved edit, as kithtown/saving keeps them: what it changed, and what was there before.
-- A page sends an edit again under the same id when no answer came, and it counts once.
create table if not exists saved_ops (
  account_id text not null references accounts(account_id) on delete cascade,
  id text not null,
  list text not null,
  unit_id text not null,
  seq integer not null, -- the updated_at it left
  base_seq integer, -- the one it was made on
  author text not null,
  at integer not null,
  kind text not null,
  source text not null,
  patch text not null,
  unset text,
  before text not null,
  primary key (account_id, id)
);
create index if not exists saved_ops_by_unit on saved_ops (account_id, list, unit_id, seq);
`

/** A list's own table, for a new site's migration. */
export const savedListSql = (table: string): string => {
  named(table)
  return `create table if not exists ${table} (
  account_id text not null references accounts(account_id) on delete cascade,
  id text not null,
  body text not null, -- the item's own JSON; empty once it is deleted
  updated_at integer not null,
  deleted_at integer, -- a deleted one stays as a row, so every other device drops its copy
  primary key (account_id, id)
);
`
}

/** Table names go into the SQL as they are. */
function named(table: string) {
  if (!/^[a-z][a-z0-9_]*$/.test(table)) throw new Error(`Not a table name: ${table}`)
}

/** A saved body: what the server reads of it is only this. */
export interface SavedBody extends Body {
  id: string
  updatedAt: number
}

/** One list, and what its site does around the shared steps. `Me` is its signed-in account. */
export interface D1List<Me extends { readonly accountId: string }> {
  /** The table, the list's name in its address and answer. */
  readonly table: string
  /** One of them, in words: "character". */
  readonly one: string
  readonly maxBytes: number
  /** The most an account holds. */
  readonly most: number
  /** Whether a body is one this site stores. Default: any. */
  readonly isOne?: ((body: Body) => boolean) | undefined
  /** What the site keeps its own way whatever the page says (a name held elsewhere). */
  readonly keep?: ((me: Me, body: SavedBody) => Promise<SavedBody> | SavedBody) | undefined
  /** Why one not saved before can't be, or null. */
  readonly refuseNew?: ((me: Me, body: SavedBody) => Promise<Response | null>) | undefined
  /**
   * A save landed: the body it replaced, if any, and the one kept. For tidying up: one that fails
   * is logged and not run again.
   */
  readonly saved?:
    | ((me: Me, before: string | undefined, after: string) => Promise<void>)
    | undefined
  /**
   * Before it is marked gone, which a device never asks again: why it can't be, or null. A 4xx is
   * final, and the page puts the item back; a 5xx is asked again.
   */
  readonly deleting?: ((me: Me, id: string) => Promise<Response | null>) | undefined
  /** It is gone: the body it had, if any. Like `saved`, run once. */
  readonly deleted?: ((me: Me, before: string | undefined) => Promise<void>) | undefined
}

const ID = /^[a-z0-9-]{4,40}$/
/** Edits one request may hold. */
const MOST_OPS = 50
/**
 * Characters of log kept for one item: its newest ops, whatever they weigh, and older ones up to
 * this. A GM's count apart, so a player's many marks don't push them out.
 */
const LOG_SIZE = 1_000_000
/** How often a batch is tried again when another save lands between its read and its write. */
const TRIES = 3

type Row = { id: string; body: string; updated_at: number; deleted_at: number | null }

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  })
const refusal = (errorMessage: string, status: number) => json({ errorMessage }, status)

const isText = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 100
const isBody = (x: unknown): x is Body => typeof x === 'object' && x !== null && !Array.isArray(x)

/** An op as a page sent it, or null. */
function readOp(raw: unknown): OpInput | null {
  if (!isBody(raw)) return null
  const { id, unitId, baseSeq, at, kind, source, patch, unset } = raw
  if (!isText(id) || !isText(unitId) || !isText(kind) || !isText(source)) return null
  if (!ID.test(unitId) || !isBody(patch) || !Number.isSafeInteger(at)) return null
  if (baseSeq !== null && !Number.isSafeInteger(baseSeq)) return null
  if (unset !== undefined && !(Array.isArray(unset) && unset.every(isText))) return null
  return {
    id,
    unitId,
    baseSeq: baseSeq as number | null,
    at: at as number,
    kind,
    source,
    patch,
    ...(unset === undefined ? {} : { unset: unset as string[] })
  }
}

/**
 * The answer for a request to a list's address, or `null` for a method or path that is not one of
 * its own. The caller has checked who is signed in and, for a write, that the page is the site's.
 */
export async function handleSavedList<Me extends { readonly accountId: string }>(
  request: Request,
  db: D1Like,
  me: Me,
  list: D1List<Me>,
  now: number = Date.now()
): Promise<Response | null> {
  named(list.table)
  const base = `/api/${list.table}`
  const path = new URL(request.url).pathname.replace(/(.)\/$/, '$1')
  if (path !== base && !path.startsWith(`${base}/`)) return null
  const meant = request.headers.get(FOR_ACCOUNT)
  if (meant !== null && meant !== me.accountId)
    return refusal('Another account is signed in', SAVED.another)
  const [id = '', log, ...more] = path.slice(base.length + 1).split('/')
  if (log !== undefined)
    return log === GM_EDITS && more.length === 0 && ID.test(id) && request.method === 'GET'
      ? json({ edits: await gmEdits(db, list.table, me.accountId, id) })
      : null
  if (id === '' && request.method === 'GET') return listed(db, list.table, me.accountId)
  if (id === '' && request.method === 'POST') return saveOps(request, db, me, list, now)
  if (ID.test(id) && request.method === 'DELETE') return deleteOne(db, me, list, id, now)
  return null
}

/** A GM at one of a player's items. The site has checked that they run the campaign it plays in. */
export interface GmEdit<Me extends { readonly accountId: string }> {
  /** The GM's account: each edit is theirs in the log. */
  readonly gm: string
  /** Whose item it is. */
  readonly player: Me
  readonly id: string
  /**
   * What is the player's alone, as a name in a field that holds an object: left out of every
   * answer, and kept as it is by every edit.
   */
  readonly hidden?: readonly (readonly [field: string, name: string])[] | undefined
  /** Fields a GM sees and may not change. */
  readonly locked?: readonly string[] | undefined
}

/**
 * A GM's edits of a player's item, saved to the player's account as the player's own are and under
 * the same rules. `GET` answers `{ item, edits }`, `POST { ops }` as the list does, with the
 * item's GM edits beside it. `null` for another method.
 */
export async function handleGmEdit<Me extends { readonly accountId: string }>(
  request: Request,
  db: D1Like,
  list: D1List<Me>,
  edit: GmEdit<Me>,
  now: number = Date.now()
): Promise<Response | null> {
  named(list.table)
  const { player, id } = edit
  if (request.method === 'POST') return saveOps(request, db, player, list, now, edit)
  if (request.method !== 'GET') return null
  const [row] = await rowsOf(db, list.table, player.accountId, [id])
  if (!row) return refusal(`No such ${list.one}`, 404)
  if (row.deleted_at !== null) return refusal('Deleted', SAVED.gone)
  return json({
    item: shownTo(edit, bodyOf(row)),
    edits: await gmEdits(db, list.table, player.accountId, id, edit)
  })
}

type Hides = Pick<GmEdit<never>, 'hidden' | 'locked'>

/** A body, or some fields of one, as a GM is shown it. */
const shownTo = ({ hidden = [] }: Hides, body: Body): Body =>
  hidden.reduce((shown, path) => withValueAt(shown, path, undefined), body)

/** A GM's op as it is saved, with what they were not shown as `body` has it; or why it can't be. */
function asGmEdit(
  { hidden = [], locked = [] }: Hides,
  op: OpInput,
  body: Body,
  now: number
): OpInput | string {
  const field = fieldsOf(op).find(each => locked.includes(each))
  if (field !== undefined) return `A GM can’t change "${field}"`
  let { patch } = op
  for (const path of hidden) {
    const [top] = path
    if (op.unset?.includes(top) || (top in patch && !isBody(patch[top])))
      return `A GM can’t change "${top}"`
    if (top in patch) patch = withValueAt(patch, path, valueAt(body, path))
  }
  return { ...op, at: now, source: GM_EDIT, patch }
}

/** The newest GM edits of an item that its log reads: a page's worth. */
const MOST_EDITS = 50

async function gmEdits(
  db: D1Like,
  table: string,
  accountId: string,
  id: string,
  hides: Hides = {}
): Promise<LogRow[]> {
  const { results } = await db
    .prepare(
      `select id, unit_id as unitId, seq, base_seq as baseSeq, author, at, kind, source, patch,
         unset, before from saved_ops
       where account_id = ? and list = ? and unit_id = ? and source = ? and author <> account_id
       order by seq desc limit ${MOST_EDITS}`
    )
    .bind(accountId, table, id, GM_EDIT)
    .all<
      Omit<Op, 'patch' | 'unset' | 'before' | 'state'> &
        Record<'patch' | 'before', string> & { unset: string | null }
    >()
  const ops = results.map(
    ({ unset, ...row }): Op => ({
      ...row,
      state: 'applied',
      patch: shownTo(hides, JSON.parse(row.patch) as Body),
      before: shownTo(hides, JSON.parse(row.before) as Body),
      ...(unset === null ? {} : { unset: JSON.parse(unset) as string[] })
    })
  )
  return entityLog(ops)
}

async function listed(db: D1Like, table: string, accountId: string): Promise<Response> {
  const { results } = await db
    .prepare(
      `select id, body, updated_at, deleted_at from ${table} where account_id = ? order by updated_at desc`
    )
    .bind(accountId)
    .all<Row>()
  return json({
    [table]: results.filter(r => r.deleted_at === null).map(bodyOf),
    deleted: results.filter(r => r.deleted_at !== null).map(r => r.id)
  })
}

async function deleteOne<Me extends { readonly accountId: string }>(
  db: D1Like,
  me: Me,
  list: D1List<Me>,
  id: string,
  now: number
): Promise<Response> {
  const refused = await list.deleting?.(me, id)
  if (refused) return refused
  const [before] = await rowsOf(db, list.table, me.accountId, [id])
  await db.batch([
    db
      .prepare(
        `insert into ${list.table} (account_id, id, body, updated_at, deleted_at) values (?, ?, '', ?, ?)
         on conflict (account_id, id) do update set body = '', updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at`
      )
      .bind(me.accountId, id, now, now),
    db
      .prepare('delete from saved_ops where account_id = ? and list = ? and unit_id = ?')
      .bind(me.accountId, list.table, id)
  ])
  await afterwards(list.deleted?.(me, before?.body || undefined))
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}

async function rowsOf(db: D1Like, table: string, accountId: string, ids: readonly string[]) {
  const { results } = await db
    .prepare(
      `select id, body, updated_at, deleted_at from ${table}
       where account_id = ? and id in (${ids.map(() => '?').join(', ')})`
    )
    .bind(accountId, ...ids)
    .all<Row>()
  return results
}

/** One item through a batch: its row as read, null for a new one, and as the ops leave it. */
type Draft = { id: string; row: Row | null; unit: Unit; ops: Op[] }

async function saveOps<Me extends { readonly accountId: string }>(
  request: Request,
  db: D1Like,
  me: Me,
  list: D1List<Me>,
  now: number,
  edit?: GmEdit<Me>
): Promise<Response> {
  const { table, one } = list
  const answer = async (items: Body[], status = 200) =>
    edit
      ? json(
          {
            items: items.map(item => shownTo(edit, item)),
            edits: await gmEdits(db, table, me.accountId, edit.id, edit)
          },
          status
        )
      : json({ items }, status)
  const text = await request.text()
  // An op holds no more than the whole item, and the values it takes the place of are not sent.
  if (sizeOf(text) > list.maxBytes * 2)
    return refusal(`That ${one} is too large to save`, SAVED.tooLarge)
  let raw: unknown
  try {
    raw = (JSON.parse(text) as { ops?: unknown }).ops
  } catch {
    return refusal(`Not a ${one}`, 400)
  }
  const ops = Array.isArray(raw) && raw.length <= MOST_OPS ? raw.map(readOp) : []
  if (ops.length === 0 || ops.includes(null)) return refusal('Not an edit', 400)
  let sent = ops as OpInput[]
  if (edit && sent.some(op => op.unitId !== edit.id)) return refusal('Not an edit', 400)
  const ids = [...new Set(sent.map(op => op.unitId))]

  for (let tries = 1; ; tries++) {
    const rows = await rowsOf(db, table, me.accountId, ids)
    if (rows.some(row => row.deleted_at !== null)) return refusal('Deleted', SAVED.gone)
    if (edit) {
      const [row] = rows
      // A GM starts nobody a new one.
      if (!row) return refusal(`No such ${one}`, 404)
      const mine = (ops as OpInput[]).map(op => asGmEdit(edit, op, bodyOf(row), now))
      const no = mine.find(each => typeof each === 'string')
      if (no !== undefined) return refusal(no, 400)
      sent = mine as OpInput[]
    }
    const seen = await seenOps(db, me.accountId, table, sent)
    const drafts = new Map<string, Draft>()
    for (const id of ids) {
      const row = rows.find(each => each.id === id) ?? null
      const body = row ? bodyOf(row) : {}
      drafts.set(id, {
        id,
        row,
        unit: { kind: one, body, headSeq: row?.updated_at ?? 0, fieldSeqs: {} },
        ops: []
      })
    }
    const result = tried(list, edit?.gm ?? me.accountId, sent, drafts, seen, now)
    if (!result.ok) {
      if (result.reason === 'invalid') return refusal(result.message, 400)
      const op = sent.find(each => each.id === result.opId) as OpInput
      const row = drafts.get(op.unitId)?.row
      // Made on a copy the account does not have at all: the page sends the whole item.
      if (!row) return refusal(`No such ${one}`, 404)
      return answer([bodyOf(row)], SAVED.conflict)
    }
    const changed = [...drafts.values()].filter(draft => draft.ops.length > 0)
    for (const draft of changed) {
      const body = draft.unit.body as SavedBody
      const kept = (await list.keep?.(me, body)) ?? body
      draft.unit = { ...draft.unit, body: kept }
      if (sizeOf(JSON.stringify(kept)) > list.maxBytes)
        return refusal(`That ${one} is too large to save`, SAVED.tooLarge)
    }
    const added = changed.filter(draft => draft.row === null)
    if (added.length > 0) {
      const count = await db
        .prepare(`select count(*) as n from ${table} where account_id = ? and deleted_at is null`)
        .bind(me.accountId)
        .first<{ n: number }>()
      if ((count?.n ?? 0) + added.length > list.most)
        return refusal(`An account holds ${list.most} ${table} at most`, 422)
      for (const draft of added) {
        const refused = await list.refuseNew?.(me, draft.unit.body as SavedBody)
        if (refused) return refused
      }
    }
    if (changed.length > 0)
      try {
        await db.batch(changed.flatMap(draft => writes(db, list.table, me.accountId, draft)))
      } catch (error) {
        // Another save landed since the read, and nothing of this one did: looked at again.
        if (tries < TRIES && (await moved(db, table, me.accountId, changed))) continue
        throw error
      }
    for (const { row, unit } of changed)
      await afterwards(list.saved?.(me, row?.body, JSON.stringify(unit.body)))
    return answer([...drafts.values()].map(draft => draft.unit.body))
  }
}

const sizeOf = (text: string) => new TextEncoder().encode(text).length
/** A row's body, under the row's own number: a page names the copy it edits by it. */
const bodyOf = (row: Row): Body => ({
  ...(JSON.parse(row.body) as Body),
  updatedAt: row.updated_at
})

/** What a site does after a write that stands: its failure is no reason to say the write failed. */
async function afterwards(work: Promise<void> | undefined) {
  try {
    await work
  } catch (error) {
    console.error('a hook after a save failed', error)
  }
}

/** The batch applied to what was read, in memory: `writes` puts it in the database. */
function tried(
  list: Pick<D1List<never>, 'isOne' | 'one'>,
  author: string,
  sent: readonly OpInput[],
  drafts: Map<string, Draft>,
  seen: ReadonlyMap<string, Pick<Op, 'id' | 'unitId' | 'seq'>>,
  now: number
): BatchResult {
  const applyOp = createApplyOp<string>({
    parse: (_, body) => {
      const { id } = body
      return typeof id === 'string' && (list.isOne?.(body) ?? true)
        ? { ok: true, body }
        : { ok: false, message: `Not a ${list.one}` }
    },
    whole: () => true
  })
  return applyBatch<Draft>(
    {
      op: id => seen.get(id) ?? null,
      unitOf: draft => draft.unit,
      transaction: work => work(),
      put: (draft, unit, op) => {
        draft.unit = unit
        draft.ops.push(op)
      }
    },
    (unit, op) => {
      // The newest copy is stamped by the clock here, and always later than the one it replaces.
      const next = Math.max(now, unit.headSeq + 1)
      const draft = drafts.get(op.unitId) as Draft
      if (draft.row !== null || draft.ops.length > 0) {
        const stamped = { ...op, patch: { ...op.patch, updatedAt: next } }
        return applyOp(unit, stamped, next)
      }
      // New: the op is the whole of it.
      if (op.baseSeq !== null) return { ok: false, reason: 'conflict', fields: [] }
      const body = { ...patched({}, op), updatedAt: next }
      if ((body as Body).id !== op.unitId || list.isOne?.(body) === false)
        return { ok: false, reason: 'invalid', message: `Not a ${list.one}` }
      return { ok: true, unit: { ...unit, body, headSeq: next }, seq: next, before: {} }
    },
    author,
    sent,
    op => drafts.get(op.unitId) as Draft
  )
}

async function seenOps(db: D1Like, accountId: string, table: string, ops: readonly OpInput[]) {
  const { results } = await db
    .prepare(
      `select id, unit_id as unitId, seq from saved_ops
       where account_id = ? and list = ? and id in (${ops.map(() => '?').join(', ')})`
    )
    .bind(accountId, table, ...ops.map(op => op.id))
    .all<{ id: string; unitId: string; seq: number }>()
  return new Map(results.map(op => [op.id, op]))
}

/** Whether any of these items is no longer as it was read. */
async function moved(db: D1Like, table: string, accountId: string, drafts: readonly Draft[]) {
  const rows = await rowsOf(
    db,
    table,
    accountId,
    drafts.map(draft => draft.id)
  )
  return drafts.some(({ id, row }) => {
    const is = rows.find(each => each.id === id)
    return is?.updated_at !== row?.updated_at || is?.deleted_at !== row?.deleted_at
  })
}

/**
 * What puts one item and its ops in the database. The ops go first, and hold the write to the copy
 * that was read: `seq` may not be null, so the transaction fails whole where the row has moved.
 */
function writes(db: D1Like, table: string, accountId: string, draft: Draft): D1Statement[] {
  const { id, row, unit, ops } = draft
  const body = JSON.stringify(unit.body)
  const there = row
    ? `(select ? from ${table} where account_id = ? and id = ? and deleted_at is null and updated_at = ?)`
    : '?'
  return [
    ...ops.map(op =>
      db
        .prepare(
          `insert into saved_ops (account_id, id, list, unit_id, seq, base_seq, author, at, kind, source, patch, unset, before)
           values (?, ?, ?, ?, ${there}, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          accountId,
          op.id,
          table,
          id,
          ...(row ? [op.seq, accountId, id, row.updated_at] : [op.seq]),
          op.baseSeq,
          op.author,
          op.at,
          op.kind,
          op.source,
          JSON.stringify(op.patch),
          op.unset ? JSON.stringify(op.unset) : null,
          JSON.stringify(op.before ?? {})
        )
    ),
    row
      ? db
          .prepare(`update ${table} set body = ?, updated_at = ? where account_id = ? and id = ?`)
          .bind(body, unit.headSeq, accountId, id)
      : db
          .prepare(
            `insert into ${table} (account_id, id, body, updated_at, deleted_at) values (?, ?, ?, ?, null)`
          )
          .bind(accountId, id, body, unit.headSeq),
    db
      .prepare(
        `delete from saved_ops where account_id = ?1 and id in (
           select id from (
             select id, sum(length(patch) + length(before)) over (
               partition by author = account_id order by seq desc rows
               between unbounded preceding and 1 preceding) as newer
             from saved_ops where account_id = ?1 and list = ?2 and unit_id = ?3)
           where newer > ${LOG_SIZE})`
      )
      .bind(accountId, table, id)
  ]
}
