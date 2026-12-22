import type { PersonId } from '../people.ts'
import { and, eq, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'

/**
 * A player's own character on a campaign, written by them on the game's home base.
 *
 * Only somebody on the roster as a player has one: a GM runs the table, and
 * somebody who isn't on it has no seat to describe. Whether they are on the
 * roster is D1's answer, as everywhere else, so the character is kept on the
 * roster row itself (`campaign_members`). A character kept in the words table
 * still shows for anyone who hasn't written their own; once they have, theirs
 * wins (`character_set_at`).
 */
export const CHARACTER_LIMITS = { name: 80, sheetUrl: 500, description: 500 } as const

export interface CharacterInput {
  name: string
  sheetUrl: string | null
  description: string | null
}

export class InvalidCharacter extends Error {}

/** The request body as a character, or the reason it isn't one. */
export function characterFrom(input: Record<string, unknown>): CharacterInput {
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
  const description = text(input.description)
  if (description.length > CHARACTER_LIMITS.description) {
    throw new InvalidCharacter(
      `Keep the description under ${CHARACTER_LIMITS.description} characters.`
    )
  }
  return { name, sheetUrl: sheetUrl || null, description: description || null }
}

/**
 * Save the viewer's character on a campaign. "not-a-player" when they aren't
 * on its roster as a player; the caller has already decided they may see it.
 */
export async function putOwnCharacter(
  env: Env,
  campaignId: string,
  userId: PersonId,
  input: CharacterInput,
  /** The game site that saved it for them, through the gateway; else they wrote it on Kith. */
  site?: string
): Promise<'saved' | 'not-a-player'> {
  const d = db(env)
  const where = and(
    eq(schema.campaignMembers.campaignId, campaignId),
    eq(schema.campaignMembers.userId, userId)
  )
  const before = await d.select().from(schema.campaignMembers).where(where).get()
  if (!before || before.role !== 'player') return 'not-a-player'

  // Saved again on Kith with nothing of who it is changed, it is still from where it was.
  const same = before.characterName === input.name && before.characterSheetUrl === input.sheetUrl
  const after = {
    characterName: input.name,
    characterSheetUrl: input.sheetUrl,
    characterDescription: input.description,
    characterSite: site ?? (same ? before.characterSite : 'kith')
  }
  await d.batch([
    d
      .update(schema.campaignMembers)
      .set({ ...after, characterSetAt: sql`(unixepoch())` })
      .where(where),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: userId,
      action: 'member.character',
      targetType: 'campaign',
      targetId: campaignId,
      detail: {
        userId,
        before: {
          characterName: before.characterName,
          characterSheetUrl: before.characterSheetUrl,
          characterDescription: before.characterDescription,
          characterSite: before.characterSite
        },
        after
      }
    })
  ])
  return 'saved'
}
