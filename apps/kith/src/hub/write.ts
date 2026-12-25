import type { PersonId } from '../people.ts'
import { eq, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { isVisibility } from './visibility.ts'

/**
 * Who may see a campaign: what the site shows of it, nothing the scheduler reads. Every write lands in audit_log,
 * like every other organiser write.
 */
export class InvalidListing extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidListing'
  }
}

export interface ListingInput {
  visibility?: unknown
  tagline?: unknown
  pitch?: unknown
  heroUrl?: unknown
  soundUrl?: unknown
}

export async function updateListing(
  env: Env,
  _kind: 'campaign',
  id: string,
  input: ListingInput,
  actor: PersonId
): Promise<boolean> {
  const set: Record<string, unknown> = {}
  // A table's words are its words entry now (src/cms/game-words.ts); writing
  // D1's older columns here would be hidden behind it.
  if ([input.tagline, input.pitch, input.heroUrl, input.soundUrl].some(v => v !== undefined)) {
    throw new InvalidListing(
      'A campaign’s tagline, pitch, image and sound are written in its Settings'
    )
  }
  if (input.visibility !== undefined) {
    if (!isVisibility(input.visibility))
      throw new InvalidListing('visibility is public, members or organisers')
    set.visibility = input.visibility
  }
  if (Object.keys(set).length === 0) throw new InvalidListing('nothing to change')

  const table = schema.campaigns
  const d = db(env)
  const before = await d.select().from(table).where(eq(table.id, id)).get()
  if (!before) return false

  await d.batch([
    d
      .update(table)
      .set({ ...set, updatedAt: sql`(unixepoch())` })
      .where(eq(table.id, id)),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'campaign.listing',
      targetType: 'campaign',
      targetId: id,
      detail: { after: set }
    })
  ])
  return true
}
