import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { dmOnce } from '../discord/admin-dm.ts'
import { placeText } from '../discord/markdown.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { circleIsStaging } from '../projection/staging.ts'
import { DM_ALWAYS } from './dm-choice.ts'
import type { EmailAbout } from './email-reminders.ts'

/** What its ledger rows start with, apart from the channel's posts of the same news. */
export const NEWS_DM = 'news-dm'

/**
 * A session's news by DM, once per person and label: to whoever asked for the bot's DMs
 * themselves. The channel's post says it too, so a GM's choice alone sends none. `missed` is
 * one its job should try again. Never throws, so nobody else goes without.
 */
export async function dmNews(
  env: Env,
  about: EmailAbout,
  person: PersonId,
  label: string,
  lines: readonly string[],
  again: boolean
): Promise<'sent' | 'off' | 'failed' | 'missed'> {
  try {
    if (about.staging || (await circleIsStaging(env, about.circleId))) return 'off'
    const user = await db(env)
      .select({ botDms: schema.users.botDms, dmState: schema.users.dmState })
      .from(schema.users)
      .where(eq(schema.users.id, person))
      .get()
    if (user?.botDms !== DM_ALWAYS || user.dmState === 'closed') return 'off'
    const told = await dmOnce(env, {
      to: person,
      targetId: about.targetId,
      label: `${NEWS_DM}:${label}:${person}`,
      circleId: about.circleId,
      payload: {
        content: placeText(lines.join('\n')),
        components: [],
        allowed_mentions: { parse: [], roles: [] }
      }
    })
    // Refused, it isn't kept as `dm_state`: they may only not be in that server yet.
    if (told.outcome === 'closed') return 'off'
    // Another run has it, or died at it: not known to have gone.
    if (told.outcome === 'already' && !told.sent) return again ? 'missed' : 'failed'
    return 'sent'
  } catch (error) {
    console.error('news DM failed', about.targetId, person, error)
    return again ? 'missed' : 'failed'
  }
}
