import type { PersonId } from '../people.ts'
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { linksTo } from '../privacy/characters.ts'
import type { Site } from '../sites.ts'

/**
 * A player's own character on a campaign, written by them on the game's home base:
 * a name and a link to its sheet. The character itself lives where the sheet does.
 *
 * Only a player has one: a GM runs the table, and somebody who isn't on it has
 * no seat to describe. Whether they are is D1's answer, as everywhere else, so
 * the character is kept on the roster row itself (`campaign_members`), or on
 * their signup while the table forms, which hands it on. A character kept in the words table
 * still shows for anyone who hasn't written their own; once they have, theirs
 * wins (`character_set_at`).
 */
export const CHARACTER_LIMITS = { name: 80, sheetUrl: 500 } as const

export interface CharacterInput {
  name: string
  sheetUrl: string | null
}

export class InvalidCharacter extends Error {}

/** The request body as a character, or the reason it isn't one. A `null` name takes it off: null. */
export function characterFrom(input: Record<string, unknown>): CharacterInput | null {
  if (input.name === null) return null
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const name = text(input.name)
  if (!name) throw new InvalidCharacter('Your character needs a name.')
  if (name.length > CHARACTER_LIMITS.name) {
    throw new InvalidCharacter(`Keep the name under ${CHARACTER_LIMITS.name} characters.`)
  }
  const sheetUrl = text(input.sheetUrl)
  if (sheetUrl) {
    if (sheetUrl.length > CHARACTER_LIMITS.sheetUrl)
      throw new InvalidCharacter('That sheet link is too long.')
    let ok = false
    try {
      const url = new URL(sheetUrl)
      ok = url.protocol === 'https:' || url.protocol === 'http:'
    } catch {
      ok = false
    }
    if (!ok) throw new InvalidCharacter('The sheet link should start with https://')
  }
  return { name, sheetUrl: sheetUrl || null }
}

/**
 * Save the viewer's character on a campaign, or with null take it off: a game
 * site only one last saved from there, else nothing changes.
 * "not-a-player" when they are no player on its roster, nor signed up while it
 * forms (to take one off, neither on it nor signed up); the caller has already decided
 * they may see it.
 */
export async function putOwnCharacter(
  env: Env,
  campaignId: string,
  userId: PersonId,
  input: CharacterInput | null,
  /** The game site that saved it for them, through the gateway; else they wrote it on Kith. */
  site?: Site
): Promise<'saved' | 'not-a-player'> {
  const d = db(env)
  const { campaignMembers: members, campaigns, signups } = schema
  // Who is on the roster and signed up too plays one character on both.
  const seat = and(eq(members.campaignId, campaignId), eq(members.userId, userId))
  const claim = and(
    eq(signups.targetType, 'campaign_forming'),
    eq(signups.targetId, campaignId),
    eq(signups.userId, userId)
  )
  const [member, signup, campaign] = await Promise.all([
    d.select().from(members).where(seat).get(),
    d.select().from(signups).where(claim).get(),
    d.select({ state: campaigns.state }).from(campaigns).where(eq(campaigns.id, campaignId)).get()
  ])
  const player = member?.role === 'player' ? member : undefined
  const audit = (before: Kept, after: Kept) =>
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: userId,
      action: 'member.character',
      targetType: 'campaign',
      targetId: campaignId,
      detail: { userId, before: kept(before), after }
    })
  const setAt = { characterSetAt: sql`(unixepoch())` }

  // Who played whom is a concluded campaign's record: all a site may still do is unshare its sheet.
  if (site && campaign?.state === 'CONCLUDED') {
    if (!member) return 'not-a-player'
    const link = member.characterSheetUrl
    if (!link || input?.sheetUrl || !linksTo(site, link)) return 'saved'
    const unshared = { ...kept(member), characterSheetUrl: null }
    await d.batch([
      d
        .update(members)
        .set({ characterSheetUrl: null })
        .where(and(seat, eq(members.characterSheetUrl, link))),
      audit(member, unshared)
    ])
    return 'saved'
  }

  if (input === null) {
    // Wherever one is kept: a signup still waiting, or a GM who played, may play one day.
    const rows = [member, signup].filter(row => row !== undefined)
    if (rows.length === 0) return 'not-a-player'
    const held = rows.find(row =>
      site
        ? row.characterSite === site
        : row.characterName !== null ||
          row.characterSheetUrl !== null ||
          row.characterSetAt === null
    )
    if (held === undefined) return 'saved'
    // Set too: an older one in the words table must not show in its place.
    const off = { ...NOBODY, ...setAt }
    await d.batch([
      // A site's own as this is written, not one saved by hand since.
      d
        .update(members)
        .set(off)
        .where(and(seat, site && eq(members.characterSite, site))),
      d
        .update(signups)
        .set(off)
        .where(and(claim, site && eq(signups.characterSite, site))),
      audit(held, NOBODY)
    ])
    return 'saved'
  }

  const waits = signup?.state === 'in' || signup?.state === 'waitlisted'
  const before = player ?? (!member && campaign?.state === 'FORMING' && waits ? signup : undefined)
  if (!before) return 'not-a-player'
  // Saved again on Kith with nothing of who it is changed, it is still from where it was.
  const same = before.characterName === input.name && before.characterSheetUrl === input.sheetUrl
  const after: Kept = {
    characterName: input.name,
    characterSheetUrl: input.sheetUrl,
    characterSite: site ?? (same ? before.characterSite : 'kith')
  }
  await d.batch([
    // The roster row for a signup too: it is there if the table started since it was read.
    d
      .update(members)
      .set({ ...after, ...setAt })
      .where(and(seat, eq(members.role, 'player'))),
    d
      .update(signups)
      .set({ ...after, ...setAt })
      .where(and(claim, inArray(signups.state, ['in', 'waitlisted']))),
    audit(before, after)
  ])
  return 'saved'
}

/** A character as a roster row or a signup keeps it. */
type Kept = Pick<
  typeof schema.campaignMembers.$inferSelect,
  'characterName' | 'characterSheetUrl' | 'characterSite'
>
const NOBODY: Kept = { characterName: null, characterSheetUrl: null, characterSite: null }
const kept = ({ characterName, characterSheetUrl, characterSite }: Kept): Kept => ({
  characterName,
  characterSheetUrl,
  characterSite
})
