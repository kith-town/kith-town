/**
 * Read-only share links: a random token that names one account's saved item
 * (a character, a sheet). Whoever holds the link reads that item and nothing
 * else; stopping deletes the row, so the old link stops working. One link
 * per item: sharing again gives the same link.
 *
 * The rows live in a site's D1 table ({@link sharesSql}). What a shared item
 * shows others (its private notes left out) is the site's to decide, and so
 * is whether the item still exists: a site calls `stop` when it deletes one,
 * and reads the item itself after `resolve`.
 *
 * The other model, a Public flag with a link derived from the item's id and
 * name and nothing stored, is `@kithtown/core`'s `sharePath`.
 */

import type { Identity } from '../auth/auth-config'
import type { Sql } from '../d1/sql'
import { errorJson, json, sameOrigin } from '../http'

/** 16 random bytes, base64url: 22 characters nobody can guess. */
export function shareToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** Whether `text` could be a {@link shareToken}. */
export const isShareToken = (text: string): boolean => /^[A-Za-z0-9_-]{22}$/.test(text)

export interface SharesTable {
  /** Default `shares`. Duality.town's is `character_shares`. */
  table?: string | undefined
  /** The column naming the item. Default `item_id`; Duality.town's is `character_id`. */
  itemColumn?: string | undefined
  /** The sign-in's accounts table it references, where the site names its own (`AuthConfig.tables`). Default `accounts`. */
  accounts?: string | undefined
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/

function names(table: SharesTable): { table: string; item: string; accounts: string } {
  const names = {
    table: table.table ?? 'shares',
    item: table.itemColumn ?? 'item_id',
    accounts: table.accounts ?? 'accounts'
  }
  if (!IDENT.test(names.table) || !IDENT.test(names.item) || !IDENT.test(names.accounts))
    throw new TypeError(
      `Share table "${names.table}.${names.item}" (on ${names.accounts}) is not a plain SQL name`
    )
  return names
}

/** The table's SQL, for a site's migrations. */
export function sharesSql(table: SharesTable = {}): string {
  const n = names(table)
  return `create table if not exists ${n.table} (
  token text primary key,
  account_id text not null references ${n.accounts}(account_id) on delete cascade,
  ${n.item} text not null,
  created_at integer not null,
  unique (account_id, ${n.item})
);
`
}

export interface ShareLink {
  accountId: string
  itemId: string
}

export interface Shares {
  /** The item's link, or `null` when it is not shared. */
  linkOf(accountId: string, itemId: string): Promise<string | null>
  /** The item's link, made the first time. */
  share(accountId: string, itemId: string): Promise<string>
  /** The link stops working. */
  stop(accountId: string, itemId: string): Promise<void>
  /** Whose item a token names, or `null`: not a token, or stopped. */
  resolve(token: string): Promise<ShareLink | null>
  /**
   * The owner's `GET`, `POST` and `DELETE` on one item's link: `{ token }`,
   * `{ token }` made the first time, or `204`. `saved` says whether the item
   * is saved in the account (a link to nothing is refused with `409`).
   * `null` for any other method.
   */
  handle(
    request: Request,
    me: Pick<Identity, 'accountId'>,
    itemId: string,
    saved: () => Promise<boolean>
  ): Promise<Response | null>
}

/** Share links in a site's D1 table. */
export function createShares(
  sql: Sql,
  table: SharesTable = {},
  now: () => number = Date.now
): Shares {
  const n = names(table)
  const shares: Shares = {
    async linkOf(accountId, itemId) {
      const row = await sql.first<{ token: string }>(
        `select token from ${n.table} where account_id = ? and ${n.item} = ?`,
        accountId,
        itemId
      )
      return row?.token ?? null
    },
    async share(accountId, itemId) {
      const token = shareToken()
      // One link per item: a second share, even a racing one, keeps the first.
      await sql.run(
        `insert into ${n.table} (token, account_id, ${n.item}, created_at) values (?, ?, ?, ?)
         on conflict (account_id, ${n.item}) do nothing`,
        token,
        accountId,
        itemId,
        now()
      )
      return (await shares.linkOf(accountId, itemId)) ?? token
    },
    async stop(accountId, itemId) {
      await sql.run(
        `delete from ${n.table} where account_id = ? and ${n.item} = ?`,
        accountId,
        itemId
      )
    },
    async resolve(token) {
      if (!isShareToken(token)) return null
      const row = await sql.first<{ account_id: string; item: string }>(
        `select account_id, ${n.item} as item from ${n.table} where token = ?`,
        token
      )
      return row ? { accountId: row.account_id, itemId: row.item } : null
    },
    async handle(request, me, itemId, saved) {
      if (request.method === 'GET')
        return json({ token: await shares.linkOf(me.accountId, itemId) })
      if (request.method !== 'POST' && request.method !== 'DELETE') return null
      // The cookie alone must not share or stop anything for its owner.
      if (!sameOrigin(request)) return new Response('Forbidden', { status: 403 })
      if (request.method === 'DELETE') {
        await shares.stop(me.accountId, itemId)
        return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
      }
      if (!(await saved())) {
        // A link left by an item deleted without `stop` goes with it.
        await shares.stop(me.accountId, itemId)
        return errorJson(409, 'Save this to your account first')
      }
      return json({ token: await shares.share(me.accountId, itemId) })
    }
  }
  return shares
}
