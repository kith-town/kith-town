// Which of an account's items its GMs edited lately, for a count in a site's header.
import type { D1Like } from './d1'
import { GM_EDIT } from './wire'

/** An account's item its GM edited, and when they last did, in milliseconds. */
export interface GmEdited {
  readonly list: string
  readonly id: string
  readonly at: number
}

/**
 * Every item of an account its GMs edited in the last 30 days: the site leaves out any deleted
 * since. An edit its log has no line for (`isBookkeeping`) is none.
 */
export async function gmEdited(
  db: D1Like,
  accountId: string,
  now: number = Date.now()
): Promise<GmEdited[]> {
  const { results } = await db
    .prepare(
      `select list, unit_id as id, max(at) as at from saved_ops
       where account_id = ? and source = ? and author <> account_id and at > ?
         and (unset is not null
           or exists (select 1 from json_each(saved_ops.patch) where key <> 'updatedAt'))
       group by list, unit_id order by at desc`
    )
    .bind(accountId, GM_EDIT, now - 30 * 24 * 60 * 60_000)
    .all<GmEdited>()
  return results
}
