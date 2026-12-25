import { and, asc, eq } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { db, schema } from '../db/index.ts'
import { wikiPages } from '../db/wiki-tables.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { forReader, nameKey, sameName } from '../wiki-words.ts'
import { hasLines } from './lines.ts'
import { canAct } from './visibility.ts'

/**
 * A campaign's wiki: its people, places and things, written by everybody in it (Jrvs, 2026-12-25).
 * Only they read it, whoever can see the campaign's page.
 *
 * What is the GM's alone never leaves here for anybody else: a hidden page, what was saved while it
 * was hidden, GM notes, and the title behind a link to a hidden page. {@link Reader} is the one
 * place that decides it, so every answer about the wiki is built from one.
 */
export type WikiPage = typeof wikiPages.$inferSelect

/** A page's `sheetMark` while its player has no character yet: it has their own name. */
export const NO_CHARACTER = 'none'

/** Who plays a character's page now. */
export interface Playing {
  person: PersonId
  sheetUrl: string | null
  /** The game site that couldn't say whom they play just now: this may be the page of one from before. */
  away?: string
}

export interface Reader {
  campaignId: string
  person: PersonId
  /** Its GM: sees what is hidden, hides and deletes. */
  gm: boolean
  /** Every page they may open, by title. */
  pages: WikiPage[]
  /** Who plays which character's page now. */
  playing: ReadonlyMap<string, Playing>
  /** The page a title leads to, for them. */
  find: (title: string) => WikiPage | undefined
}

/** Its GM, or who stands in for one: not its circle's owner, who may play in it under another GM. */
export async function leads(env: Env, campaignId: string, circleId: string, person: PersonId) {
  const { campaignMembers } = schema
  const gms = await db(env)
    .select({ userId: campaignMembers.userId })
    .from(campaignMembers)
    .where(and(eq(campaignMembers.campaignId, campaignId), eq(campaignMembers.role, 'gm')))
    .all()
  if (gms.length > 0) return gms.some(gm => gm.userId === person)
  return canAct(env, person, { circleId, campaignId })
}

/** Which campaign, and its circle. */
export interface OfCampaign {
  id: string
  circleId: string
}

/**
 * The wiki as this person may read it, or undefined for somebody not in the campaign. Its pages are
 * as they are, without the party's made first (`wikiFor`): enough to tell what a link leads to.
 */
export async function wikiAsIs(
  env: Env,
  campaign: OfCampaign,
  person: PersonId
): Promise<Reader | undefined> {
  // All at once: each read is its own trip to the database.
  const [inIt, gm, rows] = await Promise.all([
    hasLines(env, campaign, person),
    leads(env, campaign.id, campaign.circleId, person),
    pagesOf(env, campaign.id)
  ])
  return inIt ? readerOf(campaign.id, person, gm, rows, new Map()) : undefined
}

/** Every page of a campaign's, oldest first. */
export const pagesOf = (env: Env, campaignId: string): Promise<WikiPage[]> =>
  db(env)
    .select()
    .from(wikiPages)
    .where(eq(wikiPages.campaignId, campaignId))
    .orderBy(asc(wikiPages.createdAt), asc(wikiPages.id))
    .all()

export function readerOf(
  campaignId: string,
  person: PersonId,
  gm: boolean,
  rows: WikiPage[],
  playing: ReadonlyMap<string, Playing>
): Reader {
  const pages = rows
    .filter(page => gm || page.hidden === 0)
    .sort((a, b) => a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1))
  const byTitle = new Map<string, WikiPage>()
  const add = (title: string, page: WikiPage) => {
    const key = nameKey(title)
    if (!byTitle.has(key)) byTitle.set(key, page)
  }
  // One players see before one they don't, one somebody named before one with a player's own name,
  // and what a page is called now before what one was.
  const unnamed = (page: WikiPage) => Number(page.sheetMark === NO_CHARACTER)
  for (const page of [...pages].sort((a, b) => a.hidden - b.hidden || unnamed(a) - unnamed(b)))
    add(page.title, page)
  for (const page of pages)
    for (const old of page.oldTitles) if (gm || !old.gm) add(old.title, page)
  return { campaignId, person, gm, pages, playing, find: title => byTitle.get(nameKey(title)) }
}

/** A text of the campaign's as they may have it. */
export const wordsFor = (reader: Reader, text: string): string =>
  reader.gm ? text : forReader(text, title => reader.find(title) !== undefined)

/** A page's address, from its title: `taken` ones get a number. */
export function slugFor(title: string, taken: ReadonlySet<string>): string {
  const base =
    title
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[’']/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 50)
      .replace(/^-+|-+$/g, '') || 'page'
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

export type Database = ReturnType<typeof db>

/** In one batch: all of it lands, or none. */
export const together = <T>(d: Database, statements: BatchItem<'sqlite'>[]): Promise<T> =>
  d.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]) as Promise<T>

/**
 * An address for a new page everybody sees. Where a hidden one has it, that one moves over: a number
 * on the new one would say that another is there.
 */
export function addressFor(
  d: Database,
  pages: Pick<WikiPage, 'id' | 'slug' | 'hidden'>[],
  title: string
) {
  const shown = new Set(pages.filter(page => page.hidden === 0).map(page => page.slug))
  const slug = slugFor(title, shown)
  const inTheWay = pages.find(page => page.slug === slug)
  if (!inTheWay) return { slug, first: [] }
  const free = slugFor(title, new Set([...pages.map(page => page.slug), slug]))
  return {
    slug,
    first: [d.update(wikiPages).set({ slug: free }).where(eq(wikiPages.id, inTheWay.id))]
  }
}

/** Its titles before, with the one it has now, for links written with it. */
export function withOldTitle(
  page: Pick<WikiPage, 'title' | 'oldTitles' | 'hidden'>,
  next: string
): WikiPage['oldTitles'] {
  const before = page.oldTitles.filter(
    old => !sameName(old.title, next) && !sameName(old.title, page.title)
  )
  // One players knew it by stays theirs to follow.
  const known = page.oldTitles.some(old => !old.gm && sameName(old.title, page.title))
  return [...before, { title: page.title, gm: page.hidden === 1 && !known }].slice(-20)
}
