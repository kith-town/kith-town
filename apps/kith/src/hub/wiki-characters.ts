import { eq } from 'drizzle-orm'
import { readable } from '../cms/client.ts'
import { db, schema } from '../db/index.ts'
import { wikiPages } from '../db/wiki-tables.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { fingerprint } from '../projection/fingerprint.ts'
import { nameKey, sameName } from '../wiki-words.ts'
import { campaignRoster } from './home-base.ts'
import {
  type Playing,
  type WikiPage,
  addressFor,
  pagesOf,
  together,
  withOldTitle
} from './wiki-pages.ts'

/**
 * The wiki's pages, with one for each player's character in the party (Jrvs, 2026-12-25). The party
 * is kept in several places and written from three sites, so its pages are made and renamed here, as
 * the wiki is read, rather than by each of those.
 *
 * The same sheet under a new name is the same character, and so is a page nobody has written on:
 * those take the new name. Any other new name is a new character, and the old page stays.
 */
export async function followParty(
  env: Env,
  campaignId: string
): Promise<{ rows: WikiPage[]; playing: Map<string, Playing> }> {
  const d = db(env)
  // Without the imported characters somebody can seem to play one they don't: nothing is written then.
  const [rows, sure, campaign] = await Promise.all([
    pagesOf(env, campaignId),
    readable(env, 'characters'),
    d
      .select({ state: schema.campaigns.state })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, campaignId))
      .get()
  ])
  const playing = new Map<string, Playing>()
  if (!campaign) return { rows, playing }
  const roster = await campaignRoster(
    env,
    { id: campaignId, state: campaign.state },
    true,
    undefined
  )
  for (const { person: who, character, sheetUrl, role, state } of roster) {
    const name = character && titleOf(character)
    if (role !== 'player' || state !== 'in' || !who || !name) continue
    const person = who.id as PersonId
    const sheetMark = sheetUrl === null ? null : await fingerprint(sheetUrl)
    const page = pageOf(rows, playing, person, name, sheetMark)
    if (!sure) {
      if (page) playing.set(page.id, { person, sheetUrl })
      continue
    }
    if (!page) {
      const { slug, first } = addressFor(d, rows, name)
      const id = crypto.randomUUID()
      await together(d, [
        ...first,
        d
          .insert(wikiPages)
          .values({
            id,
            campaignId,
            slug,
            title: name,
            kind: 'character',
            playerId: person,
            sheetMark,
            version: crypto.randomUUID(),
            notesVersion: crypto.randomUUID()
          })
          // Two people looking at once: one makes it, and both read it.
          .onConflictDoNothing()
      ])
      rows.splice(0, rows.length, ...(await pagesOf(env, campaignId)))
      const made = pageOf(rows, playing, person, name, sheetMark)
      if (made) playing.set(made.id, { person, sheetUrl })
      continue
    }
    playing.set(page.id, { person, sheetUrl })
    const now = {
      title: name,
      oldTitles: sameName(page.title, name) ? page.oldTitles : withOldTitle(page, name),
      playerId: person,
      // A sheet that is no longer shared still says who it was.
      sheetMark: sheetMark ?? page.sheetMark
    }
    if (page.title === name && page.playerId === person && page.sheetMark === now.sheetMark)
      continue
    Object.assign(page, now)
    await d.update(wikiPages).set(now).where(eq(wikiPages.id, page.id))
  }
  return { rows, playing }
}

/** A character's name as a title: what a link can't hold is left out. */
export const titleOf = (name: string): string =>
  name
    .replace(/[[\]|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** The page of the character somebody plays, or none yet. One the GM hid is not it: they would have none to read. */
function pageOf(
  rows: WikiPage[],
  playing: ReadonlyMap<string, Playing>,
  person: PersonId,
  name: string,
  sheetMark: string | null
): WikiPage | undefined {
  const free = rows.filter(
    page => page.kind === 'character' && page.hidden === 0 && !playing.has(page.id)
  )
  const theirs = free.filter(page => page.playerId === person)
  const named = (page: WikiPage) => nameKey(page.title) === nameKey(name)
  return (
    theirs.find(named) ??
    theirs.find(page => sheetMark !== null && page.sheetMark === sheetMark) ??
    theirs.find(page => page.changedAt === null && page.gmNotes === '') ??
    // Written by hand before they had one.
    free.find(page => page.playerId === null && named(page))
  )
}
