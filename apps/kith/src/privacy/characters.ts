import type { BatchItem } from 'drizzle-orm/batch'
import { and, asc, eq, sql } from 'drizzle-orm'
import { resetCmsCache } from '../cms/client.ts'
import { db, schema } from '../db/index.ts'
import { wikiPages } from '../db/wiki-tables.ts'
import type { Env } from '../env.ts'
import { titleOf } from '../hub/wiki-characters.ts'
import { NO_CHARACTER } from '../hub/wiki-pages.ts'
import type { PersonId } from '../people.ts'
import { fingerprint } from '../projection/fingerprint.ts'
import type { Site } from '../sites.ts'
import { nameKey } from '../wiki-words.ts'
import { dropPictures, picturesOf } from './wiki-pictures.ts'

/** Every address a site's sheets have had, its Worker's own included: a link saved under any still names it. */
const HOSTS: Record<Site, readonly string[]> = {
  salvageunion: [
    'salvageunion.io',
    'intheunionnow.com',
    'su-srd.alxjrvs.workers.dev',
    'staging.salvageunion.io'
  ],
  'duality-town': [
    'duality.town',
    'daggerheart.town',
    'duality-town.alxjrvs.workers.dev',
    'staging.duality.town'
  ]
}

const SITES = Object.keys(HOSTS) as Site[]

/** Whether a sheet's link is to the site. */
export function linksTo(site: Site, url: string): boolean {
  try {
    return HOSTS[site].includes(new URL(url).hostname.replace(/^www\./, ''))
  } catch {
    return false
  }
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null

/** A character as a seat, or a line of the record, holds it. */
interface Played {
  name: string | null
  sheet: string | null
  /** Where it was saved from (`campaign_members.character_site`), when that was kept. */
  from: string | null
}

/** Whether a character is the site's, or null when neither its link nor where it was saved says. */
function owned(site: Site, { sheet, from }: Played): boolean | null {
  if (sheet === null) return from === null ? null : from === site
  if (linksTo(site, sheet)) return true
  // Saved from there under an address not listed, a preview's say, unless it is another site's.
  return from === site && !SITES.some(other => linksTo(other, sheet))
}

/** A character as a roster row or a signup keeps it. */
type Kept = Pick<
  typeof schema.campaignMembers.$inferSelect,
  'characterName' | 'characterSheetUrl' | 'characterSite'
>
const seated = (seat: Kept): Played => ({
  name: text(seat.characterName),
  sheet: text(seat.characterSheetUrl),
  from: seat.characterSite
})

const SIDES = ['before', 'after'] as const

/** The character one side of a line of the record names, or null when it names none. */
function playedOn(detail: unknown, side: (typeof SIDES)[number]): Played | null {
  const was = (detail as Record<string, unknown> | null)?.[side]
  if (typeof was !== 'object' || was === null) return null
  const { characterName, characterSheetUrl, characterSite } = was as Record<string, unknown>
  return { name: text(characterName), sheet: text(characterSheetUrl), from: text(characterSite) }
}

/**
 * Somebody deleted their account on `site`: their characters from there go from
 * Kith (Jrvs, Dec 22), and nobody else's, nor one from another site or written
 * here by hand. A character is the site's when it links to a sheet there, or
 * was saved from there and links to no other site's. Where neither was kept (one saved
 * before Kith kept it, a line of the record with only the name), it
 * is whose that name last was at that table, and else the site's when it is one
 * of `names`, their characters' names there.
 * Seats stay, and that they played; only who they played goes, and with it the
 * character's page in the campaign's wiki. All in one batch, so a call that fails
 * has taken nothing.
 */
export async function forgetCharactersOf(
  env: Env,
  person: PersonId,
  site: Site,
  names: readonly string[]
): Promise<void> {
  const d = db(env)
  const { campaignMembers: members, signups, auditLog, words } = schema
  const [user, seats, claims, kept, record, pages] = await Promise.all([
    d
      .select({ username: schema.users.username, discordId: schema.users.discordId })
      .from(schema.users)
      .where(eq(schema.users.id, person))
      .get(),
    d.select().from(members).where(eq(members.userId, person)).all(),
    d.select().from(signups).where(eq(signups.userId, person)).all(),
    d.select().from(words).where(eq(words.collection, 'characters')).all(),
    d
      .select({ id: auditLog.id, campaignId: auditLog.targetId, detail: auditLog.detail })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.targetType, 'campaign'),
          sql`json_extract(${auditLog.detail}, '$.userId') = ${person}`
        )
      )
      .orderBy(asc(auditLog.createdAt), sql`rowid`)
      .all(),
    d
      .select({
        id: wikiPages.id,
        campaignId: wikiPages.campaignId,
        title: wikiPages.title,
        sheetMark: wikiPages.sheetMark
      })
      .from(wikiPages)
      .where(eq(wikiPages.playerId, person))
      .all()
  ])

  // Whose each name last was at each table: the record in order, then the signups and the seats as they are.
  const last = new Map<string, boolean>()
  // A wiki's page has its character's name as a title, and a hash of the sheet.
  const titled = new Map<string, boolean>()
  const sheets = new Map<string, boolean>()
  const at = (campaignId: string, name: string) => JSON.stringify([campaignId, name])
  const note = (campaignId: string, played: Played | null) => {
    const whose = played === null ? null : owned(site, played)
    if (played === null || whose === null) return
    if (played.sheet !== null) sheets.set(played.sheet, whose)
    if (played.name === null) return
    last.set(at(campaignId, played.name), whose)
    titled.set(at(campaignId, nameKey(titleOf(played.name))), whose)
  }
  for (const { campaignId, detail } of record)
    for (const side of SIDES) note(campaignId, playedOn(detail, side))
  for (const claim of claims) note(claim.targetId, seated(claim))
  for (const seat of seats) note(seat.campaignId, seated(seat))
  const known = new Set(names.map(name => name.trim()))
  const isTheirs = (campaignId: string, played: Played): boolean =>
    owned(site, played) ??
    (played.name !== null && (last.get(at(campaignId, played.name)) ?? known.has(played.name)))

  const marks = new Map<string, boolean>()
  for (const [sheet, whose] of sheets) marks.set(await fingerprint(sheet), whose)
  const knownTitles = new Set([...known].map(name => nameKey(titleOf(name))))
  const theirPages = pages.filter(({ campaignId, title, sheetMark }) => {
    // Under their own name, which is no character's.
    if (sheetMark === NO_CHARACTER) return false
    const byName = titled.get(at(campaignId, nameKey(title)))
    return (
      (sheetMark === null ? undefined : marks.get(sheetMark)) ??
      byName ??
      knownTitles.has(nameKey(title))
    )
  })

  const writes: BatchItem<'sqlite'>[] = []
  for (const seat of seats) {
    const { campaignId, characterName, characterSheetUrl } = seat
    if (!isTheirs(campaignId, seated(seat))) continue
    writes.push(
      d
        .update(members)
        // `characterSetAt` stays: an older character in the words table must not show in its place.
        .set({
          characterName: null,
          characterSheetUrl: null,
          characterSite: null
        })
        .where(
          and(
            eq(members.userId, person),
            eq(members.campaignId, campaignId),
            // Only the one read above: another saved since is not the site's to take.
            sql`${members.characterName} IS ${characterName}`,
            sql`${members.characterSheetUrl} IS ${characterSheetUrl}`,
            sql`${members.characterSite} IS ${seat.characterSite}`
          )
        )
    )
  }
  for (const claim of claims) {
    const { targetType, targetId, characterName, characterSheetUrl } = claim
    if (!isTheirs(targetId, seated(claim))) continue
    writes.push(
      d
        .update(signups)
        .set({ characterName: null, characterSheetUrl: null, characterSite: null })
        .where(
          and(
            eq(signups.userId, person),
            eq(signups.targetType, targetType),
            eq(signups.targetId, targetId),
            sql`${signups.characterName} IS ${characterName}`,
            sql`${signups.characterSheetUrl} IS ${characterSheetUrl}`,
            sql`${signups.characterSite} IS ${claim.characterSite}`
          )
        )
    )
  }

  // Those kept in the words table, under any name `charactersFor` finds them by.
  const players = new Set(
    [person, user?.discordId, user?.username].flatMap(name => (name ? [name.toLowerCase()] : []))
  )
  for (const { slug, data } of kept) {
    const player = text(data.player)?.replace(/^@/, '').toLowerCase()
    if (player === undefined || !players.has(player)) continue
    if (
      !isTheirs(text(data.game) ?? '', {
        name: text(data.name),
        sheet: text(data.sheet),
        from: null
      })
    )
      continue
    writes.push(
      d.delete(words).where(and(eq(words.collection, 'characters'), eq(words.slug, slug)))
    )
  }

  // The record keeps that a character was saved or replaced, and no longer who it was.
  for (const { id, campaignId, detail } of record) {
    const gone = SIDES.filter(side => {
      const played = playedOn(detail, side)
      return played !== null && isTheirs(campaignId, played)
    })
    if (gone.length === 0) continue
    const paths = gone.flatMap(side =>
      ['characterName', 'characterSheetUrl'].map(field => sql`${`$.${side}.${field}`}`)
    )
    writes.push(
      d
        .update(auditLog)
        .set({ detail: sql`json_remove(${auditLog.detail}, ${sql.join(paths, sql`, `)})` })
        .where(eq(auditLog.id, id))
    )
  }

  // With the seats: a page whose character still has one is made again as the wiki is read.
  for (const { id } of theirPages) writes.push(d.delete(wikiPages).where(eq(wikiPages.id, id)))
  const pictures = await picturesOf(
    env,
    theirPages.map(page => page.id)
  )
  const [first, ...rest] = writes
  if (first === undefined) return
  await d.batch([first, ...rest])
  await dropPictures(env, person, pictures)
  resetCmsCache()
}
