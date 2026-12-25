/**
 * Who plays which character, on a campaign a game site is linked to: asked of the site each time
 * it is shown (Jrvs, 2026-12-25: "rather than a sync, a live read"), so Kith holds no copy to go
 * wrong. Everything that shows a character reads it through {@link charactersOn}.
 *
 * What the roster itself keeps (`campaign_members`, `signups`) is only what no site can say: a
 * character written by hand, on Kith, and a campaign's record once it is over, or its site's is
 * gone ({@link keepCharacters}).
 *
 * A site that doesn't answer leaves the character unknown (`away`), which is never "none", nor
 * the last one known.
 *
 * The record of a campaign that is over keeps its names, but shows a sheet of a site's only while
 * the site still does: its player may have stopped sharing it since.
 */
import type { BatchItem } from 'drizzle-orm/batch'
import { and, eq, sql } from 'drizzle-orm'
import { db, schema } from './db/index.ts'
import type { Env } from './env.ts'
import type { ArmedJob } from './jobs/arm.ts'
import { NotYet } from './jobs/not-yet.ts'
import type { PersonId } from './people.ts'
import { SITE_ORIGINS } from './origins.ts'
import { siteOfSheet } from './site-hosts.ts'
import { kithPersonOf } from './site-names.ts'
import { SITES, type Site, withTimeout } from './sites.ts'

/** How long a page waits on a site before its characters couldn't be loaded. */
const PAGE_MS = 3_000
/** The same for a Discord command, which has three seconds for all of its answer. */
export const COMMAND_MS = 1_200

/** As long as a name and a link here may be (`CHARACTER_LIMITS`). */
const MAX_NAME = 80
const MAX_LINK = 500

/** A character as a roster row or a signup keeps it. */
export type Kept = Pick<
  typeof schema.campaignMembers.$inferSelect,
  'characterName' | 'characterSheetUrl' | 'characterSetAt' | 'characterSite'
>

/** A seat with nothing kept on it. */
export const NOBODY: Kept = {
  characterName: null,
  characterSheetUrl: null,
  characterSetAt: null,
  characterSite: null
}

/** Why a character can't be changed here: it is `site`'s, or `site` can't say whether it is. */
export const changedOn = (site: string) => `This character is from ${site}. Change it there.`
export const notLoaded = (site: string) =>
  `${site} couldn’t be reached, so the character couldn’t be loaded. Try again in a few minutes.`

/** Who somebody plays, as it is now. */
export interface Played {
  name: string | null
  sheetUrl: string | null
  /** The site that says so, where it is changed. */
  site?: Site
  /** The site that couldn't say, by its name: whom they play isn't known just now. */
  away?: string
  /** Over, and its site couldn't say whether the sheet is still shared: it isn't shown just now. */
  sheetAway?: true
  /** Nobody ever said: one from the words table may show. */
  unsaid?: true
}

export interface Characters {
  /** Whom a player plays. `kept`: their seat's row, or their signup's. */
  of: (person: PersonId, kept: Kept) => Played
  /** The sites that couldn't say. */
  away: Site[]
  /** The campaign is over and has its record: only a sheet no longer shared is taken off it. */
  over: boolean
}

type There = ReadonlyMap<PersonId, { name: string; sheetUrl: string | null }>
type Answer = { site: Site; there: There | 'away' }

const asKept = (kept: Kept): Played => ({
  name: kept.characterName,
  sheetUrl: kept.characterSheetUrl,
  ...(kept.characterSetAt === null ? { unsaid: true as const } : {})
})

/** Where a kept character was saved from (`kith`: by hand), or by its sheet before that was kept. */
const siteOf = (kept: Kept): string | null =>
  kept.characterSite ??
  (kept.characterSheetUrl === null ? null : (siteOfSheet(kept.characterSheetUrl) ?? null))

/** The characters on a campaign now, asked once of each site linked to it. Never throws. */
export async function charactersOn(
  env: Env,
  campaignId: string,
  ms: number = PAGE_MS
): Promise<Characters> {
  const { campaigns, siteLinks } = schema
  const links = await db(env)
    .select({
      site: siteLinks.site,
      siteCampaignId: siteLinks.siteCampaignId,
      keptAt: campaigns.charactersKeptAt
    })
    .from(siteLinks)
    .innerJoin(campaigns, eq(campaigns.id, siteLinks.campaignId))
    .where(eq(siteLinks.campaignId, campaignId))
    .all()
  const answers = await Promise.all(
    links.map(
      async ({ site, siteCampaignId }): Promise<Answer> => ({
        site,
        there: await ask(env, site, { kithCampaignId: campaignId, siteCampaignId }, ms)
      })
    )
  )
  const over = links.some(({ keptAt }) => keptAt !== null)
  return {
    over,
    away: answers.flatMap(({ site, there }) => (there === 'away' ? [site] : [])),
    of: (person, kept) => (over ? recorded : played)(answers, person, kept)
  }
}

function played(answers: Answer[], person: PersonId, kept: Kept): Played {
  for (const { site, there } of answers) {
    const theirs = typeof there === 'string' ? undefined : there.get(person)
    if (theirs) return { ...theirs, site }
  }
  const away = answers.find(({ there }) => there === 'away')
  if (away) return { name: null, sheetUrl: null, away: SITES[away.site].name }
  // One kept from a site that is asked now: it says there is none.
  if (answers.some(({ site }) => site === siteOf(kept))) return { name: null, sheetUrl: null }
  return asKept(kept)
}

/** Who somebody played on a campaign that is over. */
function recorded(answers: Answer[], person: PersonId, kept: Kept): Played {
  const was = asKept(kept)
  const from = answers.find(({ site }) => site === siteOf(kept))
  if (was.sheetUrl === null || from === undefined) return was
  if (from.there === 'away') return { ...was, sheetUrl: null, sheetAway: true }
  const theirs = from.there.get(person)
  const same = theirs?.sheetUrl === was.sheetUrl || theirs?.name === was.name
  return { ...was, sheetUrl: same ? (theirs?.sheetUrl ?? null) : null }
}

async function ask(
  env: Env,
  site: Site,
  campaign: { kithCampaignId: string; siteCampaignId: string },
  ms: number
): Promise<There | 'away'> {
  const bound = SITES[site].binding(env)
  try {
    if (bound?.characters === undefined) return 'away'
    const answer = await withTimeout(bound.characters(campaign), ms)
    if (answer?.ok !== true || !Array.isArray(answer.characters)) throw new Error('no answer')
    const people = await Promise.all(
      answer.characters.map(async raw => {
        const name = raw.name.trim().slice(0, MAX_NAME).trim()
        const person = name ? await kithPersonOf(env, raw.person) : null
        return person === null ? [] : [[person, { name, sheetUrl: linkOf(raw.sheetUrl) }] as const]
      })
    )
    // Somebody with two accounts there plays the first that has a character.
    return new Map(people.flat().reverse())
  } catch (error) {
    console.error(`${site} could not say who plays whom`, campaign.kithCampaignId, error)
    return 'away'
  }
}

const linkOf = (url: unknown): string | null =>
  typeof url === 'string' && url.length <= MAX_LINK && /^https?:\/\//i.test(url) ? url : null

export const KEEP_JOB = 'campaign.keep-characters'

/** Armed as a campaign concludes: who played whom is its record from then on. */
export const keepJob = (campaignId: string): ArmedJob => ({
  id: `${KEEP_JOB}:${campaignId}`,
  kind: KEEP_JOB,
  payload: { campaignId },
  runAt: Math.floor(Date.now() / 1000)
})

/** That record, written once every site has said; asked live until then. */
export async function keepForGood(env: Env, payload: Record<string, unknown>): Promise<void> {
  const { campaignId } = payload as { campaignId: string }
  if (!(await keepCharacters(env, campaignId))) throw new NotYet(600, 'a site can’t say yet')
  const { campaigns } = schema
  await db(env)
    .update(campaigns)
    .set({ charactersKeptAt: sql`(unixepoch())` })
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.state, 'CONCLUDED')))
}

/**
 * Write who plays whom now on the campaign's own rows, while its site can still say. False, with
 * nothing written, when one can't. With `only`, just that site's characters, whatever another says:
 * of a campaign that has its record, only their sheets.
 */
export async function keepCharacters(env: Env, campaignId: string, only?: Site): Promise<boolean> {
  const d = db(env)
  const { campaignMembers: members, signups } = schema
  const claimed = and(eq(signups.targetType, 'campaign_forming'), eq(signups.targetId, campaignId))
  const [characters, seats, claims] = await Promise.all([
    charactersOn(env, campaignId),
    d.select().from(members).where(eq(members.campaignId, campaignId)).all(),
    d.select().from(signups).where(claimed).all()
  ])
  if (characters.over && only === undefined) return true
  if (only === undefined ? characters.away.length > 0 : characters.away.includes(only)) return false
  /** What the row should say, or null when it says so. */
  const anew = (person: PersonId, kept: Kept) => {
    const said = characters.of(person, kept)
    // The record stays, but for a sheet its player stopped sharing: soon nobody can say so.
    if (characters.over)
      return siteOf(kept) === only && said.sheetUrl !== kept.characterSheetUrl
        ? { characterSheetUrl: said.sheetUrl }
        : null
    const now = only === undefined || said.site === only ? said : { name: null, sheetUrl: null }
    // Nobody of that site's, and no old one of its to take off.
    if (now !== said && (siteOf(kept) !== only || said.name !== null)) return null
    const same = now.name === kept.characterName && now.sheetUrl === kept.characterSheetUrl
    if (same && (now.site === undefined || now.site === kept.characterSite)) return null
    return {
      characterName: now.name,
      characterSheetUrl: now.sheetUrl,
      characterSite: now.site ?? null,
      characterSetAt: sql`(unixepoch())`
    }
  }
  const writes: BatchItem<'sqlite'>[] = []
  for (const seat of seats) {
    const row = seat.role === 'player' && anew(seat.userId, seat)
    if (row)
      writes.push(
        d
          .update(members)
          .set(row)
          .where(and(eq(members.campaignId, campaignId), eq(members.userId, seat.userId)))
      )
  }
  for (const claim of claims) {
    const row = anew(claim.userId, claim)
    if (row)
      writes.push(
        d
          .update(signups)
          .set(row)
          .where(and(claimed, eq(signups.userId, claim.userId)))
      )
  }
  const [first, ...rest] = writes
  if (first) await d.batch([first, ...rest])
  return true
}

/**
 * What takes a site's characters, saved by `at`, off the campaigns `which` selects (from its `?4`
 * on, `binds`) that aren't over: nothing links them to it any more, so it can't say who they are now.
 * One that is over keeps its names, without the sheets: it can't say either whether those are shared.
 */
export function takeCharactersOff(
  env: Env,
  site: Site,
  at: number,
  which: string,
  ...binds: string[]
): D1PreparedStatement[] {
  const taking = (table: string, set: string, where: string) =>
    env.DB.prepare(
      `UPDATE ${table} SET ${set}
       WHERE ${where}
         AND coalesce(character_site, iif(character_sheet_url LIKE ?3 || '/%', ?1, '')) = ?1
         AND coalesce(character_set_at, 0) <= ?2`
    ).bind(site, at, SITE_ORIGINS[site], ...binds)
  const off = (table: string, campaign: string) =>
    taking(
      table,
      `character_name = NULL, character_sheet_url = NULL, character_site = NULL,
         character_set_at = unixepoch()`,
      `${campaign} IN (SELECT id FROM campaigns WHERE state != 'CONCLUDED' AND id IN (${which}))`
    )
  return [
    off('campaign_members', 'campaign_id'),
    off('signups', "target_type = 'campaign_forming' AND target_id"),
    taking(
      'campaign_members',
      'character_sheet_url = NULL, character_site = ?1',
      `campaign_id IN (SELECT id FROM campaigns WHERE state = 'CONCLUDED' AND id IN (${which}))`
    )
  ]
}

/** What a campaign's own rows keep of each player's character: their seat's, or while they wait for one their signup's. */
export async function keptAt(env: Env, campaignId: string): Promise<Map<PersonId, Kept>> {
  const { campaignMembers: members, signups } = schema
  const fields = <T extends typeof members | typeof signups>(table: T) => ({
    userId: table.userId,
    characterName: table.characterName,
    characterSheetUrl: table.characterSheetUrl,
    characterSetAt: table.characterSetAt,
    characterSite: table.characterSite
  })
  const d = db(env)
  const [claims, seats] = await Promise.all([
    d
      .select(fields(signups))
      .from(signups)
      .where(and(eq(signups.targetType, 'campaign_forming'), eq(signups.targetId, campaignId)))
      .all(),
    d.select(fields(members)).from(members).where(eq(members.campaignId, campaignId)).all()
  ])
  return new Map([...claims, ...seats].map(({ userId, ...kept }) => [userId, kept]))
}
