import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { placesOf } from '../campaigns/claims.ts'
import { circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { campaignConduct, personConduct } from '../db/conduct-tables.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { siteVisibility } from '../projection/staging.ts'
import { personFrom } from './people.ts'
import { canSee, type Viewer } from './visibility.ts'

/**
 * Codes of conduct (Jrvs, Dec 23): there is no site-wide one. Anybody may keep
 * one on their account, and it is shown on every campaign they GM. A campaign
 * may have one of its own as well, written by whoever runs it.
 */
export const CONDUCT_MAX = 8000

/** A GM's code of conduct, and whose it is. */
export interface GmConduct {
  id: string
  name: string
  body: string
}

export interface CampaignConduct {
  /** The campaign's own, in Markdown. */
  campaign: string | null
  /** Its GMs' own: only those who have written one, the longest at the table first. */
  gms: GmConduct[]
}

/** Somebody's own, whether or not they run anything. */
export async function conductOf(env: Env, person: PersonId): Promise<string | null> {
  const row = await db(env)
    .select({ body: personConduct.body })
    .from(personConduct)
    .where(eq(personConduct.userId, person))
    .get()
  return row?.body ?? null
}

/** Write somebody's own, or with nothing in it, take it away. */
export async function putConduct(env: Env, person: PersonId, body: string | null): Promise<void> {
  const d = db(env)
  if (body === null) await d.delete(personConduct).where(eq(personConduct.userId, person))
  else
    await d
      .insert(personConduct)
      .values({ userId: person, body })
      .onConflictDoUpdate({
        target: personConduct.userId,
        set: { body, updatedAt: sql`(unixepoch())` }
      })
}

/** What a campaign goes by. Whether the reader may see the campaign is the caller's to ask. */
export async function campaignConductOf(env: Env, campaignId: string): Promise<CampaignConduct> {
  const d = db(env)
  const { campaignMembers, users } = schema
  const [own, gms] = await Promise.all([
    d
      .select({ body: campaignConduct.body })
      .from(campaignConduct)
      .where(eq(campaignConduct.campaignId, campaignId))
      .get(),
    d
      .select({ user: users, body: personConduct.body })
      .from(campaignMembers)
      .innerJoin(users, eq(users.id, campaignMembers.userId))
      .innerJoin(personConduct, eq(personConduct.userId, campaignMembers.userId))
      .where(
        and(
          eq(campaignMembers.campaignId, campaignId),
          eq(campaignMembers.role, 'gm'),
          eq(campaignMembers.ghost, 0)
        )
      )
      .orderBy(asc(campaignMembers.joinedAt), asc(campaignMembers.userId))
      .all()
  ])
  return {
    campaign: own?.body ?? null,
    gms: gms.map(({ user, body }) => {
      const { id, name } = personFrom(user)
      return { id, name, body }
    })
  }
}

/** Write a campaign's own, or take it away; its history says who did. */
export async function putCampaignConduct(
  env: Env,
  campaignId: string,
  body: string | null,
  actor: PersonId
): Promise<void> {
  const d = db(env)
  await d.batch([
    body === null
      ? d.delete(campaignConduct).where(eq(campaignConduct.campaignId, campaignId))
      : d
          .insert(campaignConduct)
          .values({ campaignId, body })
          .onConflictDoUpdate({
            target: campaignConduct.campaignId,
            set: { body, updatedAt: sql`(unixepoch())` }
          }),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'campaign.conduct',
      targetType: 'campaign',
      targetId: campaignId,
      detail: { after: body }
    })
  ])
}

/** One campaign somebody plays in, and what it goes by. */
export interface PlayedConduct extends CampaignConduct {
  slug: string
  name: string
}

/** Every campaign the viewer plays in, and may see, that has a code of conduct, but for their own. */
export async function conductWherePlaying(env: Env, viewer: Viewer): Promise<PlayedConduct[]> {
  const person = viewer.userId
  if (!person) return []
  const d = db(env)
  const { campaignMembers, campaigns } = schema
  const [seats, places] = await Promise.all([
    d
      .select({ id: campaignMembers.campaignId, role: campaignMembers.role })
      .from(campaignMembers)
      .where(and(eq(campaignMembers.userId, person), eq(campaignMembers.ghost, 0)))
      .all(),
    placesOf(env, person)
  ])
  const ids = [...new Set([...seats.map(row => row.id), ...places.map(row => row.campaignId)])]
  if (ids.length === 0) return []
  const rows = await d
    .select()
    .from(campaigns)
    .where(
      and(inArray(campaigns.id, ids), isNull(campaigns.offAt), ne(campaigns.state, 'CONCLUDED'))
    )
    .orderBy(asc(campaigns.name))
    .all()
  // A test or hidden campaign is its GMs' to see, not every player's. Asked of the rows, not
  // `listingFor`, which would ask Discord about each.
  const runs = new Set(seats.filter(seat => seat.role === 'gm').map(seat => seat.id))
  const seen = rows.filter(
    row =>
      runs.has(row.id) ||
      canSee(siteVisibility(row.visibility, row.staging), viewer, true, circleOf(row))
  )
  const all = await Promise.all(
    seen.map(async ({ id: slug, name }) => {
      const { campaign, gms } = await campaignConductOf(env, slug)
      return { slug, name, campaign, gms: gms.filter(gm => gm.id !== person) }
    })
  )
  return all.filter(row => row.campaign !== null || row.gms.length > 0)
}
