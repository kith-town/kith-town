// Who can't make the session being played now, as Kith has it (see ./index.ts).
import type { CampaignCopy, KithClient, Session } from '@kithtown/client'
import type { Sql } from '../d1/sql'
import { accountsOfEach, type SiteNaming } from './accounts'
import type { CampaignParts } from './campaigns'
import { siteGateway } from './gateway'
import { readKithTable } from './read'
import { KithRefusal, passOn, refuse } from './refusal'
import type { CampaignSite } from './site'

/** A session counts as being played from an hour before its time until three hours after its end. */
const EARLY = 3_600
const LATE = 3 * 3_600
/** How long ago one may have started and still be the one that runs late. */
const LONGEST = 24 * 3_600

const playing = ({ startsAt, endsAt }: Pick<Session, 'startsAt' | 'endsAt'>, now: number) =>
  now >= startsAt - EARLY && now < endsAt + LATE

/**
 * The accounts here of the players who said Out to the session being played at `now` (unix
 * seconds), as `client`, its GM, sees it. None when no session is. Throws a `KithRefusal` when
 * Kith can't be asked or won't say.
 */
export async function outOfSession(
  client: KithClient,
  sql: Sql,
  copy: CampaignCopy,
  naming: SiteNaming,
  now: number
): Promise<readonly string[]> {
  const table = await readKithTable(client, copy.campaignId)
  if (table === 'away') throw refuse('unreachable')
  if (table === 'refused')
    throw new KithRefusal('kith', 403, 'Kith.town doesn’t show you this campaign.')
  const { held, recent } = table
  // An Out puts a session on hold, and a table that plays on without settling it leaves it there.
  const next = held ?? table.next
  const last = recent[0]
  // Past its end Kith no longer calls it the next one, though the table may still be at it.
  const id =
    next !== null && playing(next, now)
      ? next.sessionId
      : last !== undefined && last.startsAt > now - LONGEST
        ? last.sessionId
        : null
  if (id === null) return []
  const session = await client.session(id).catch((error: unknown) => {
    throw passOn(error)
  })
  if (session.state === 'CANCELLED' || !playing(session, now)) return []
  const out = new Set(session.attendance.flatMap(a => (a.intent === 'out' ? [a.person.id] : [])))
  const players = copy.players.filter(player => out.has(player.person))
  return [...new Set((await accountsOfEach(sql, players, naming)).flat())]
}

/** {@link outOfSession} for the site's campaign `id`, asked as `viewer`; null for one not on Kith. */
export async function outOfCampaign(
  { kith, sql, naming }: CampaignSite,
  parts: Pick<CampaignParts, 'linkOf' | 'held'>,
  viewer: string,
  id: string,
  now: number = Math.floor(Date.now() / 1000)
): Promise<readonly string[] | null> {
  if ((await parts.linkOf(id)) === null) return null
  const held = await parts.held(id)
  // Linked before this site kept copies: whom Kith means can't be told yet.
  if (held === null) return []
  if (kith === undefined) throw refuse('unreachable')
  return outOfSession(siteGateway(kith, viewer), sql, held.copy, naming, now)
}
