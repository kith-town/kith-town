import { eq, inArray } from 'drizzle-orm'
import { union } from 'drizzle-orm/sqlite-core'
import { db } from '../db/index.ts'
import { personIds } from '../db/people-tables.ts'
import { wikiEdits, wikiPages } from '../db/wiki-tables.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

const UPLOADED = '/media/'

/** Every picture some pages have had, to go with them. */
export async function picturesOf(env: Env, pages: string[]): Promise<string[]> {
  const d = db(env)
  const found = new Set<string>()
  // A query takes 100 values at most, and this one names them twice.
  for (let i = 0; i < pages.length; i += 40) {
    const some = pages.slice(i, i + 40)
    const rows = await union(
      d.select({ url: wikiPages.pictureUrl }).from(wikiPages).where(inArray(wikiPages.id, some)),
      d.select({ url: wikiEdits.pictureUrl }).from(wikiEdits).where(inArray(wikiEdits.pageId, some))
    ).all()
    for (const { url } of rows) if (url?.startsWith(UPLOADED)) found.add(url)
  }
  return [...found]
}

/**
 * Takes those they uploaded themselves out of the bucket, once the pages are gone. One on another
 * page, or in its history, stays. A failure is logged: the rest of a deletion doesn't wait on it.
 */
export async function dropPictures(env: Env, person: PersonId, urls: string[]): Promise<void> {
  const media = env.MEDIA
  if (!media || urls.length === 0) return
  const d = db(env)
  // An upload keeps the id they had then, and two accounts made one had two (`src/people-move.ts`).
  const before = await d
    .select({ id: personIds.oldId })
    .from(personIds)
    .where(eq(personIds.userId, person))
    .all()
  const them = new Set<string>([person, ...before.map(row => row.id)])
  for (const url of urls)
    try {
      const kept = await union(
        d
          .select({ url: wikiPages.pictureUrl })
          .from(wikiPages)
          .where(eq(wikiPages.pictureUrl, url)),
        d.select({ url: wikiEdits.pictureUrl }).from(wikiEdits).where(eq(wikiEdits.pictureUrl, url))
      ).all()
      const key = url.slice(UPLOADED.length)
      // Its address can be put on any page, so whose upload it was is what counts.
      const by = kept.length === 0 ? (await media.head(key))?.customMetadata?.by : undefined
      if (by !== undefined && them.has(by)) await media.delete(key)
    } catch (error) {
      console.error('privacy: a wiki picture was not deleted', error)
    }
}
