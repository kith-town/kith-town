import { eq } from 'drizzle-orm'
import { invitesOf, type NamedInvite } from '../campaigns/again.ts'
import { gmOf } from '../campaigns/roster.ts'
import { circleOf } from '../circles/index.ts'
import { playedAgain } from '../db/again-tables.ts'
import { db, schema } from '../db/index.ts'
import { getSetting, SETTING_KEYS } from '../db/settings.ts'
import { currentPerson } from '../db/users.ts'
import { dmOnce } from '../discord/admin-dm.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import type { Env } from '../env.ts'
import { personFrom } from '../hub/people.ts'
import { NotYet } from '../jobs/not-yet.ts'
import type { PersonId } from '../people.ts'
import { DM_NEVER } from './dm-choice.ts'
import { sendClaimed, SITE } from './email-reminders.ts'

/**
 * Somebody a GM invited by name to play again (`src/campaigns/again.ts`), told by DM and by email, each if
 * they have it on. Their Inbox has the invite either way, and is where they answer it.
 */
type Invited = { campaignId: string; userId: PersonId }

/** The invite, while it still waits on them: answered already, or its campaign over, it is no news. */
async function waiting(env: Env, { campaignId, userId }: Invited) {
  const to = await currentPerson(env, userId)
  const invite = (await invitesOf(env, to)).find(one => one.campaignId === campaignId)
  return invite && { to, invite, gm: await gmName(env, campaignId) }
}

/** What to call whoever runs it. */
export async function gmName(env: Env, campaignId: string): Promise<string> {
  const gm = await gmOf(env, campaignId)
  const user =
    gm && (await db(env).select().from(schema.users).where(eq(schema.users.id, gm)).get())
  return user ? personFrom(user).name : 'The GM'
}

const about = ({ campaignId, circleId, invitedAt }: NamedInvite) => ({
  // Its own each time: an address may be another campaign's by now.
  targetId: `invited:${campaignId}:${invitedAt}`,
  circleId
})

/**
 * The circle whose server the DM goes by: the one they played in, which they are likeliest to be
 * on, or the new one's. A new campaign may be in a circle of its GM's with no Discord.
 */
async function dmCircle(env: Env, { campaignId, circleId }: NamedInvite): Promise<string> {
  const from = await db(env)
    .select({ circleId: schema.campaigns.circleId })
    .from(playedAgain)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, playedAgain.fromId))
    .where(eq(playedAgain.campaignId, campaignId))
    .get()
  const before = from && circleOf(from)
  return before && (await getSetting(env, SETTING_KEYS.guildId, before)) ? before : circleId
}

/** The job: DM them, if they take the bot's DMs. */
export async function dmInvited(env: Env, invited: Invited): Promise<void> {
  const told = await waiting(env, invited)
  if (!told) return
  const { to, invite, gm } = told
  const user = await db(env)
    .select({ botDms: schema.users.botDms, dmState: schema.users.dmState })
    .from(schema.users)
    .where(eq(schema.users.id, to))
    .get()
  if (!user || user.botDms === DM_NEVER || user.dmState === 'closed') return
  const sent = await dmOnce(env, {
    to,
    ...about(invite),
    circleId: await dmCircle(env, invite),
    label: `invited:${to}`,
    payload: {
      content: `${escapeMarkdown(gm)} invites you to play **${escapeMarkdown(invite.name)}**.\nJoin, or say not this time: ${SITE}/inbox`,
      components: [],
      allowed_mentions: { parse: [], roles: [] }
    }
  })
  if (sent.outcome === 'already' && !sent.sent)
    throw new NotYet(60, `invite to ${invite.campaignId}: a DM is under way`)
}

/** The same by email. */
export async function emailInvited(env: Env, invited: Invited, again: boolean): Promise<void> {
  const told = env.EMAIL ? await waiting(env, invited) : undefined
  if (!told) return
  const { to, invite, gm } = told
  const sent = await sendClaimed(
    env,
    about(invite),
    to,
    'invited',
    `${gm} invites you to play ${invite.name}`,
    [`${gm} invites you to play ${invite.name}.`, 'Join, or say not this time:', `${SITE}/inbox`],
    again
  )
  if (sent === 'missed') throw new Error(`invite to ${invite.campaignId}: not told yet`)
}
