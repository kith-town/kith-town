/**
 * A site's pack shelf: the packs players list for everyone (see
 * `@kithtown/core`'s packs), the readers' reports on them, and a site admin's
 * queue for hiding or clearing them, in three D1 tables.
 *
 * - **Listed is a row.** The site writes a pack's listing row while its maker
 *   shares it with everyone ({@link PackShelf.list}) and drops it when they stop
 *   ({@link PackShelf.unlist}); the body is the site's own JSON.
 * - **Hidden outlives listing.** A takedown is its own row, so unlisting and
 *   listing again does not undo it.
 * - **Who may** report or moderate is the caller's to check (a signed-in
 *   reader, a site admin); the shelf keeps the rows and refuses only a report
 *   on an unlisted pack, on the reader's own, or with no reason.
 *
 * The tables are {@link packShelfSql}; a site that had them before the kit
 * names its own (`tables`, `key`, `group`) and keeps its data where it is.
 */

import type { ReportRefusal } from '@kithtown/core'
import { REPORT_REASON_MAX, reportReason } from '@kithtown/core'
import type { D1Like, D1Statement } from '../../d1/sql'
import { parseJson } from '../../d1/sql'

/** The three tables' names. */
export interface PackShelfTables {
  /** One row per listed pack. Default `pack_listings`. */
  listings: string
  /** One report per reader per pack. Default `pack_reports`. */
  reports: string
  /** A pack's takedown. Default `pack_moderation`. */
  moderation: string
}

/** How a site's shelf is laid out. Every name is an SQL identifier. */
export interface PackShelfOptions {
  tables?: Partial<PackShelfTables>
  /** The pack's id column in all three tables. Default `pack_id`. */
  key?: string
  /** An optional column that groups listings (a chassis, a game system), read by `listed(group)`. */
  group?: string
  /** The most packs one `listed` read returns, newest first. Default 500. */
  limit?: number
  /** A report's longest reason. Default {@link REPORT_REASON_MAX}. */
  reasonMax?: number
}

/** One listed pack as a reader gets it. */
export interface PackListing<Body = unknown> {
  id: string
  body: Body
  madeBy: string
  sharedAt: number | null
}

/** Where one pack stands, for its page. */
export interface PackStanding {
  listed: boolean
  hidden: boolean
  /** Whether this reader has reported it. */
  reported: boolean
  ownerId: string | null
}

/** One pack as a site admin reviews it. */
export interface ModeratedPack {
  id: string
  name: string
  madeBy: string
  reportCount: number
  /** The newest reasons first. */
  reasons: string[]
  hiddenAt: number | null
}

/** A site admin's queue: reported packs most reported first, and hidden ones newest first. */
export interface PackQueue {
  reported: ModeratedPack[]
  hidden: ModeratedPack[]
}

/** A listing row as the site writes it. */
export interface PackListingRow {
  id: string
  ownerId: string
  name: string
  /** The site's JSON for the pack, as readers get it. */
  body: unknown
  madeBy: string
  sharedAt: number | null
  /** The group column's value, when the shelf has one. */
  group?: string | null
}

/** A site's shelf over its D1 database. */
export interface PackShelf {
  /** Every listed pack not hidden, newest first, or one group's. */
  listed<Body = unknown>(group?: string): Promise<PackListing<Body>[]>
  /** Where one pack stands, and whether `readerId` has reported it. */
  standing(id: string, readerId: string | null): Promise<PackStanding>
  /** Report a listed pack not hidden. One per reader: again replaces the reason. Never your own. */
  report(
    report: { id: string; reporterId: string; reason: string },
    now?: number
  ): Promise<ReportRefusal | null>
  /** Hide a pack, which settles its reports, or put it back. */
  setHidden(id: string, hidden: boolean, now?: number): Promise<void>
  /** Clear a pack's reports and leave it shown. */
  dismiss(id: string): Promise<void>
  /**
   * The site admin's queue, of listed packs: a takedown on a pack its maker
   * has since unlisted waits out of the queue, and still holds when they list it again.
   */
  queue(): Promise<PackQueue>
  /** A reader's own reports, for their account export. */
  reportsBy(reporterId: string): Promise<{ reason: string; at: number }[]>
  /**
   * The statement that writes or replaces a listing row, for the site's own
   * batch. A row another owner already holds is left as it is.
   */
  list(row: PackListingRow): D1Statement
  /** The statement that drops `ownerId`'s listing row; its reports and takedown stay. */
  unlist(id: string, ownerId: string): D1Statement
  /**
   * The statements that remove an account: its reports, and its listed packs
   * with their reports and takedowns. A pack it no longer lists leaves no row
   * that names its owner, so the site passes those ids in `packIds`.
   */
  forget(ownerId: string, packIds?: readonly string[]): D1Statement[]
}

/**
 * The shelf's defaults.
 * @internal
 */
export const PACK_SHELF_DEFAULTS: {
  tables: PackShelfTables
  key: string
  limit: number
} = {
  tables: { listings: 'pack_listings', reports: 'pack_reports', moderation: 'pack_moderation' },
  key: 'pack_id',
  limit: 500
}

const REASONS_SHOWN = 10
const QUEUE_LIMIT = 100
const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/

interface Layout {
  listings: string
  reports: string
  moderation: string
  key: string
  group: string | undefined
}

function layoutOf(options: PackShelfOptions): Layout {
  const layout: Layout = {
    ...PACK_SHELF_DEFAULTS.tables,
    ...options.tables,
    key: options.key ?? PACK_SHELF_DEFAULTS.key,
    group: options.group
  }
  for (const name of [layout.listings, layout.reports, layout.moderation, layout.key]) {
    if (!IDENTIFIER.test(name)) throw new Error(`pack shelf: "${name}" is not an SQL identifier`)
  }
  if (layout.group !== undefined && !IDENTIFIER.test(layout.group)) {
    throw new Error(`pack shelf: "${layout.group}" is not an SQL identifier`)
  }
  return layout
}

/** The shelf's tables, for a site's migrations. */
export function packShelfSql(options: PackShelfOptions = {}): string {
  const { listings, reports, moderation, key, group } = layoutOf(options)
  const groupColumn = group === undefined ? '' : `\n  ${group} text,`
  const groupIndex =
    group === undefined
      ? ''
      : `\ncreate index if not exists ${listings}_by_${group} on ${listings} (${group}, shared_at desc);`
  return `-- Packs listed for everyone, their reports and takedowns (@kithtown/worker/kith/packs).
create table if not exists ${listings} (
  ${key} text primary key,
  owner_id text not null,${groupColumn}
  name text not null,
  body text not null,
  made_by text not null,
  shared_at integer
);
create index if not exists ${listings}_by_shared on ${listings} (shared_at desc);${groupIndex}
create table if not exists ${moderation} (
  ${key} text primary key,
  hidden integer not null default 0,
  hidden_at integer
);
create index if not exists ${moderation}_by_hidden on ${moderation} (hidden, hidden_at desc);
create table if not exists ${reports} (
  ${key} text not null,
  reporter_id text not null,
  reason text not null,
  at integer not null,
  primary key (${key}, reporter_id)
);
create index if not exists ${reports}_by_reporter on ${reports} (reporter_id);
`
}

interface ModeratedColumns {
  id: string
  name: string
  made_by: string
  report_count: number
  reasons: string | null
  hidden_at: number | null
}

function moderatedOf(row: ModeratedColumns): ModeratedPack {
  return {
    id: row.id,
    name: row.name,
    madeBy: row.made_by,
    reportCount: row.report_count,
    reasons: parseJson<string[]>(row.reasons) ?? [],
    hiddenAt: row.hidden_at
  }
}

/** A site's pack shelf over `db`. */
export function packShelf(db: D1Like, options: PackShelfOptions = {}): PackShelf {
  const { listings, reports, moderation, key, group } = layoutOf(options)
  const limit = options.limit ?? PACK_SHELF_DEFAULTS.limit
  const reasonMax = options.reasonMax ?? REPORT_REASON_MAX
  const moderated = `select p.${key} as id, p.name, p.made_by, m.hidden_at,
      (select count(*) from ${reports} r where r.${key} = p.${key}) as report_count,
      (select json_group_array(reason) from (select reason from ${reports} r
         where r.${key} = p.${key} order by at desc limit ${REASONS_SHOWN})) as reasons
    from ${listings} p left join ${moderation} m on m.${key} = p.${key}`
  const ofOwner = `select ${key} from ${listings} where owner_id = ?1`

  return {
    async listed<Body>(inGroup?: string) {
      if (inGroup !== undefined && group === undefined) {
        throw new Error('pack shelf: listed(group) needs the shelf’s `group` column')
      }
      const where = inGroup === undefined ? '' : `and p.${group} = ?1`
      const statement = db.prepare(
        `select p.${key} as id, p.body, p.made_by, p.shared_at from ${listings} p
         left join ${moderation} m on m.${key} = p.${key}
         where coalesce(m.hidden, 0) = 0 ${where}
         order by p.shared_at desc limit ${limit}`
      )
      const { results } = await (inGroup === undefined ? statement : statement.bind(inGroup)).all<{
        id: string
        body: string
        made_by: string
        shared_at: number | null
      }>()
      return results.flatMap(row => {
        const body = parseJson<Body>(row.body)
        return body === null
          ? []
          : [{ id: row.id, body, madeBy: row.made_by, sharedAt: row.shared_at }]
      })
    },

    async standing(id, readerId) {
      const row = await db
        .prepare(
          `select p.owner_id, coalesce(m.hidden, 0) as hidden,
             exists (select 1 from ${reports} r where r.${key} = p.${key} and r.reporter_id = ?2)
               as reported
           from ${listings} p left join ${moderation} m on m.${key} = p.${key}
           where p.${key} = ?1`
        )
        .bind(id, readerId)
        .first<{ owner_id: string; hidden: number; reported: number }>()
      if (row === null) return { listed: false, hidden: false, reported: false, ownerId: null }
      return {
        listed: row.hidden === 0,
        hidden: row.hidden === 1,
        reported: row.reported === 1,
        ownerId: row.owner_id
      }
    },

    async report(report, now = Date.now()) {
      const owner = await db
        .prepare(
          `select p.owner_id from ${listings} p left join ${moderation} m on m.${key} = p.${key}
           where p.${key} = ?1 and coalesce(m.hidden, 0) = 0`
        )
        .bind(report.id)
        .first<{ owner_id: string }>()
      if (owner === null) return 'not-listed'
      if (owner.owner_id === report.reporterId) return 'own'
      const checked = reportReason(report.reason, reasonMax)
      if ('refusal' in checked) return checked.refusal
      await db
        .prepare(
          `insert into ${reports} (${key}, reporter_id, reason, at) values (?1, ?2, ?3, ?4)
           on conflict (${key}, reporter_id) do update set reason = excluded.reason, at = excluded.at`
        )
        .bind(report.id, report.reporterId, checked.reason, now)
        .run()
      return null
    },

    async setHidden(id, hidden, now = Date.now()) {
      if (!hidden) {
        await db
          .prepare(`update ${moderation} set hidden = 0, hidden_at = null where ${key} = ?1`)
          .bind(id)
          .run()
        return
      }
      await db.batch([
        db.prepare(`delete from ${reports} where ${key} = ?1`).bind(id),
        db
          .prepare(
            `insert into ${moderation} (${key}, hidden, hidden_at) values (?1, 1, ?2)
             on conflict (${key}) do update set hidden = 1, hidden_at = excluded.hidden_at`
          )
          .bind(id, now)
      ])
    },

    async dismiss(id) {
      await db.prepare(`delete from ${reports} where ${key} = ?1`).bind(id).run()
    },

    async queue() {
      const [reported, hidden] = await Promise.all([
        db
          .prepare(
            `select * from (${moderated} where coalesce(m.hidden, 0) = 0)
             where report_count > 0 order by report_count desc limit ${QUEUE_LIMIT}`
          )
          .all<ModeratedColumns>(),
        db
          .prepare(`${moderated} where m.hidden = 1 order by m.hidden_at desc limit ${QUEUE_LIMIT}`)
          .all<ModeratedColumns>()
      ])
      return {
        reported: reported.results.map(moderatedOf),
        hidden: hidden.results.map(moderatedOf)
      }
    },

    async reportsBy(reporterId) {
      const { results } = await db
        .prepare(`select reason, at from ${reports} where reporter_id = ?1 order by at`)
        .bind(reporterId)
        .all<{ reason: string; at: number }>()
      return results
    },

    list(row) {
      const columns = [key, 'owner_id', ...(group === undefined ? [] : [group])]
      const values: unknown[] = [row.id, row.ownerId]
      if (group !== undefined) values.push(row.group ?? null)
      columns.push('name', 'body', 'made_by', 'shared_at')
      values.push(row.name, JSON.stringify(row.body), row.madeBy, row.sharedAt)
      const updates = columns
        .filter(column => column !== key)
        .map(column => `${column} = excluded.${column}`)
      return db
        .prepare(
          `insert into ${listings} (${columns.join(', ')})
           values (${columns.map((_, at) => `?${at + 1}`).join(', ')})
           on conflict (${key}) do update set ${updates.join(', ')}
           where ${listings}.owner_id = excluded.owner_id`
        )
        .bind(...values)
    },

    unlist(id, ownerId) {
      return db
        .prepare(`delete from ${listings} where ${key} = ?1 and owner_id = ?2`)
        .bind(id, ownerId)
    },

    forget(ownerId, packIds = []) {
      const heldByOthers = `select ${key} from ${listings} where owner_id <> ?2`
      const unlisted = packIds.flatMap(id => [
        db
          .prepare(`delete from ${reports} where ${key} = ?1 and ${key} not in (${heldByOthers})`)
          .bind(id, ownerId),
        db
          .prepare(
            `delete from ${moderation} where ${key} = ?1 and ${key} not in (${heldByOthers})`
          )
          .bind(id, ownerId)
      ])
      return [
        db
          .prepare(`delete from ${reports} where reporter_id = ?1 or ${key} in (${ofOwner})`)
          .bind(ownerId),
        db.prepare(`delete from ${moderation} where ${key} in (${ofOwner})`).bind(ownerId),
        ...unlisted,
        db.prepare(`delete from ${listings} where owner_id = ?1`).bind(ownerId)
      ]
    }
  }
}
