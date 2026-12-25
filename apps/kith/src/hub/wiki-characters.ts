import { and, eq, isNull } from 'drizzle-orm'
import { readable } from '../cms/client.ts'
import { db, schema } from '../db/index.ts'
import { wikiPages } from '../db/wiki-tables.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { fingerprint } from '../projection/fingerprint.ts'
import { nameKey, sameName } from '../wiki-words.ts'
import { campaignRoster } from './home-base.ts'
import {
  NO_CHARACTER,
  type Playing,
  type WikiPage,
  addressFor,
  pagesOf,
  together,
  withOldTitle
} from './wiki-pages.ts'

/**
 * The wiki's pages, with one for each player in the party, named after their character (Jrvs,
 * 2026-12-25). The party is kept in several places and written from three sites, so its pages are
 * made and renamed here, as the wiki is read, rather than by each of those.
 *
 * The same sheet under a new name is the same character, and so is a page nobody has written on:
 * those take the new name. Any other new name is a new character, and the old page stays.
 *
 * A player with no character yet, and no page from one before, has a page under their own name
 * ({@link NO_CHARACTER}), which their character then takes over with whatever is on it.
 *
 * While their game site can't say whom somebody plays, or whether its sheet is shared, nothing of theirs is made, renamed or taken away.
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
  for (const {
    person: who,
    character,
    sheetUrl,
    characterFrom,
    characterAway,
    sheetAway,
    ...seat
  } of roster) {
    const { role, state } = seat
    if (role !== 'player' || state !== 'in' || !who) continue
    const person = who.id as PersonId
    if (characterAway !== undefined) {
      for (const page of rows)
        if (isShown(page) && page.playerId === person)
          playing.set(page.id, { person, sheetUrl: null, away: characterAway })
      continue
    }
    if (sheetAway) {
      // Its sheet is what tells their page by another name: the pages stay as they are.
      for (const page of rows)
        if (isShown(page) && page.playerId === person)
          playing.set(page.id, { person, sheetUrl: null })
      continue
    }
    const played = (character && titleOf(character)) || null
    const name = played ?? (titleOf(who.name) || 'A player')
    const sheetMark =
      played === null ? NO_CHARACTER : sheetUrl === null ? null : await fingerprint(sheetUrl)
    // Their page from a character before is a page of theirs still.
    if (played === null && hasOneFromBefore(rows, person)) continue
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
            characterSite: characterFrom ?? null,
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
      sheetMark: sheetMark ?? (page.sheetMark === NO_CHARACTER ? null : page.sheetMark),
      characterSite: characterFrom ?? null
    }
    if (
      page.title === name &&
      page.playerId === person &&
      page.sheetMark === now.sheetMark &&
      page.characterSite === now.characterSite
    )
      continue
    Object.assign(page, now)
    await d.update(wikiPages).set(now).where(eq(wikiPages.id, page.id))
  }
  if (!sure) return { rows, playing }
  // Of somebody who has left, or whose character has another page.
  const idle = rows.filter(
    page => page.sheetMark === NO_CHARACTER && untouched(page) && !playing.has(page.id)
  )
  for (const { id } of idle)
    await d
      .delete(wikiPages)
      .where(and(eq(wikiPages.id, id), isNull(wikiPages.changedAt), eq(wikiPages.gmNotes, '')))
  return { rows: rows.filter(page => !idle.includes(page)), playing }
}

/** Nobody has written on it. */
const untouched = (page: WikiPage) => page.changedAt === null && page.gmNotes === ''

const isShown = (page: WikiPage) => page.kind === 'character' && page.hidden === 0

const hasOneFromBefore = (rows: WikiPage[], person: PersonId) =>
  rows.some(page => isShown(page) && page.playerId === person && page.sheetMark !== NO_CHARACTER)

/** A character's name as a title: what a link can't hold is left out. */
export const titleOf = (name: string): string =>
  name
    .replace(/[[\]|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** The page of somebody in the party, or none yet. One the GM hid is not it: they would have none to read. */
function pageOf(
  rows: WikiPage[],
  playing: ReadonlyMap<string, Playing>,
  person: PersonId,
  name: string,
  sheetMark: string | null
): WikiPage | undefined {
  const free = rows.filter(page => isShown(page) && !playing.has(page.id))
  const theirs = free.filter(page => page.playerId === person)
  const named = (page: WikiPage) => nameKey(page.title) === nameKey(name)
  // Two accounts made one can have left two: the one written on is it.
  const own = theirs.filter(page => page.sheetMark === NO_CHARACTER)
  const before = own.find(page => !untouched(page)) ?? own[0]
  if (sheetMark === NO_CHARACTER) return before
  const same =
    theirs.find(named) ?? theirs.find(page => sheetMark !== null && page.sheetMark === sheetMark)
  if (same) return same
  // Written by hand before they had one.
  const byHand = free.find(page => page.playerId === null && named(page))
  return before ? (byHand ?? before) : (theirs.find(untouched) ?? byHand)
}
