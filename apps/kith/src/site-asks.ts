/**
 * What somebody on a game site asks to change about a campaign it keeps a copy of
 * (`POST /v1/site-campaigns/{link}/changes`, through KithGateway): made here, by the same
 * writes as on Kith, and answered with the copy as it is then. Each says how things are to be,
 * so one asked again after an answer that was lost changes nothing more.
 *
 * The site's word is taken for who is asking, and for no more: whether they run the campaign
 * is Kith's to say.
 */
import type { z } from '@hono/zod-openapi'
import type { CampaignChange, CampaignChanged } from './api/v1/site-contract.ts'
import { type CampaignCopy, confirm, copyFor } from './campaign-copy.ts'
import { fillSeats } from './campaigns/fill-seats.ts'
import {
  INVITE_REFUSALS,
  inviteOf,
  inviteTarget,
  joinAsPlayer,
  resetInvite,
  takesInvites
} from './campaigns/invites.ts'
import { leaveTable } from './campaigns/leave.ts'
import { InvalidCampaign, updateCampaign } from './campaigns/write.ts'
import { circleOf } from './circles/index.ts'
import { db, schema } from './db/index.ts'
import { currentPerson, ensureUser } from './db/users.ts'
import { eq } from 'drizzle-orm'
import type { Env } from './env.ts'
import { canAct } from './hub/visibility.ts'
import type { PersonId } from './people.ts'
import { handOver } from './site-changed.ts'
import { CharactersUnsaid, siteCampaignGone } from './site-gone.ts'
import { linkOf, NEXT_NUMBER, type SiteLink } from './site-links.ts'
import type { Site } from './sites.ts'

export type Change = z.infer<typeof CampaignChange>
type Changed = Omit<z.infer<typeof CampaignChanged>, 'copy'> & { copy: CampaignCopy | null }

/** Why not, in words for whoever asked. */
export class AskRefused extends Error {
  readonly code: 'invalid' | 'forbidden' | 'not_found' | 'conflict'
  constructor(code: AskRefused['code'], message: string) {
    super(message)
    this.name = 'AskRefused'
    this.code = code
  }
}

const UNLINKED = 'That campaign isn’t linked to Kith.town any more.'

/** A link's newest copy, for its site's nightly check. `holds` is the number the site has. */
export async function linkedCopy(
  env: Env,
  site: Site,
  linkId: string,
  holds: number | undefined
): Promise<CampaignCopy> {
  const link = await linkOf(env, site, linkId)
  if (!link) throw new AskRefused('not_found', UNLINKED)
  // Only a restore of this database leaves the site ahead: what it has is then no longer so.
  if (holds !== undefined && holds > link.number) await confirm(env, linkId, holds)
  const copy = await copyFor(env, linkId)
  if (copy === null) throw new Error(`no copy to make for ${linkId}`)
  return copy
}

/** Make the change `asker` asks for, or throw why not ({@link AskRefused}). */
export async function changeLinked(
  env: Env,
  site: Site,
  linkId: string,
  asker: PersonId,
  change: Change
): Promise<Changed> {
  const link = await linkOf(env, site, linkId)
  if (!link) {
    // Deleted already, and the answer lost.
    if (change.change === 'delete') return { outcome: 'kept', copy: null }
    throw new AskRefused('not_found', UNLINKED)
  }
  const viewer = await ensureUser(env, asker)
  const outcome = await make(env, site, link, viewer, change)
  if (change.change === 'delete') return { outcome, copy: null }
  const copy = await copyFor(env, linkId)
  // Null says they are no longer linked, so never for a link that stands.
  if (copy === null && (await linkOf(env, site, linkId)))
    throw new Error(`no copy to make for ${linkId}`)
  return { outcome, copy }
}

async function make(
  env: Env,
  site: Site,
  link: SiteLink,
  viewer: PersonId,
  change: Change
): Promise<Changed['outcome']> {
  const id = link.campaignId
  const campaign = await db(env)
    .select()
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, id))
    .get()
  if (!campaign) throw new AskRefused('not_found', UNLINKED)

  if (change.change === 'join') return join(env, site, campaign, viewer, change.invite)
  if (change.change === 'leave') {
    await takeOff(env, id, viewer, { actor: viewer, via: site })
    return 'done'
  }

  // Handed on already, by who no longer runs it: the answer was lost.
  if (
    change.change === 'hand-over' &&
    link.gmUserId === (await currentPerson(env, change.person as PersonId))
  )
    return 'done'

  if (!(await canAct(env, viewer, { circleId: circleOf(campaign), campaignId: id })))
    throw new AskRefused('forbidden', 'Only this campaign’s GM on Kith.town can do that.')
  switch (change.change) {
    case 'remove': {
      const person = await currentPerson(env, change.person as PersonId)
      await takeOff(env, id, person, { actor: viewer, via: site })
      return 'done'
    }
    case 'rename':
      try {
        if (change.name !== campaign.name)
          await updateCampaign(env, id, { name: change.name }, viewer)
      } catch (error) {
        if (error instanceof InvalidCampaign) throw new AskRefused('invalid', error.message)
        throw error
      }
      return 'done'
    case 'hand-over':
      await handOn(env, site, link, viewer, await currentPerson(env, change.person as PersonId))
      return 'done'
    case 'new-invite':
      if (!(await takesInvites(env, campaign)))
        throw new AskRefused('conflict', 'That campaign has no invite link.')
      // Another than the one they have already: this was done, by them or somebody else.
      if ((await inviteOf(env, id, viewer)) === change.replaces) await resetInvite(env, id, viewer)
      return 'done'
    case 'delete': {
      const { outcome } = await siteCampaignGone(env, site, id, viewer, link.id).catch(
        (error: unknown) => {
          if (error instanceof CharactersUnsaid) throw new AskRefused('conflict', error.message)
          throw error
        }
      )
      // Kept here, it may take more than that site did.
      await fillSeats(env, id)
      return outcome
    }
  }
}

async function join(
  env: Env,
  site: Site,
  campaign: typeof schema.campaigns.$inferSelect,
  viewer: PersonId,
  code: string | undefined
): Promise<Changed['outcome']> {
  const refused = (why: keyof typeof INVITE_REFUSALS) =>
    new AskRefused('conflict', INVITE_REFUSALS[why])
  // Why the way in no longer opens, asked again if the campaign moves on meanwhile.
  const closed = async () => {
    if (code === undefined)
      return campaign.offAt === null && (await takesInvites(env, campaign)) ? undefined : 'unknown'
    const target = await inviteTarget(env, code)
    if (!target.ok) return target.why
    return target.campaign.id === campaign.id ? undefined : 'unknown'
  }
  if (campaign.state === 'CONCLUDED') throw refused('ended')
  const shut = await closed()
  if (shut) throw refused(shut)
  const joined = await joinAsPlayer(
    env,
    { campaignId: campaign.id, state: campaign.state },
    viewer,
    closed,
    { site, invited: true }
  )
  if (!joined.ok) throw refused(joined.why)
  return joined.outcome === 'waitlisted' ? 'waitlisted' : 'done'
}

/** Off the campaign, by themselves or whoever runs it. Somebody not on it is off it already. */
async function takeOff(
  env: Env,
  campaignId: string,
  person: PersonId,
  by: { actor: PersonId; via: Site }
): Promise<void> {
  const left = await leaveTable(env, campaignId, person, by)
  if (left === 'ended')
    throw new AskRefused('conflict', 'That campaign has ended. Its roster stays as it was.')
  if (left === 'runs')
    throw new AskRefused(
      'conflict',
      by.actor === person
        ? 'You run this campaign, so hand it on or delete it instead.'
        : 'They run this campaign on Kith.town too. Make them a player there first.'
    )
}

async function handOn(
  env: Env,
  site: Site,
  link: SiteLink,
  viewer: PersonId,
  to: PersonId
): Promise<void> {
  const id = link.campaignId
  const next = await db(env)
    .select({ offAt: schema.users.offAt })
    .from(schema.users)
    .where(eq(schema.users.id, to))
    .get()
  if (!next || next.offAt !== null)
    throw new AskRefused('conflict', 'Kith.town has no account of theirs to hand it to.')
  if (to === viewer) {
    // Theirs already here, whoever the site has as its GM.
    const theirs = await env.DB.prepare(
      `UPDATE site_links SET gm_user_id = ?2, number = max(number + 1, ${NEXT_NUMBER})
       WHERE id = ?1 AND EXISTS (SELECT 1 FROM campaign_members
         WHERE campaign_id = site_links.campaign_id AND user_id = ?2 AND role = 'gm')`
    )
      .bind(link.id, viewer)
      .run()
    if (theirs.meta.changes === 0)
      throw new AskRefused(
        'conflict',
        'You run its circle, not the campaign. Make yourself its GM on Kith.town first.'
      )
    return
  }
  const { outcome } = await handOver(env, site, id, viewer, to)
  if (outcome === 'elsewhere')
    throw new AskRefused(
      'conflict',
      'It is on another game site too, which would keep the old GM. Take it off there first.'
    )
  if (outcome !== 'changed')
    throw new AskRefused('conflict', 'It couldn’t be handed on just now. Try again in a moment.')
}
