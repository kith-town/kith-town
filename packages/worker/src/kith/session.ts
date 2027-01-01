// A linked campaign on Kith as one of its people uses it from a game site: their answer to its next
// session, the stop sign, and a deleted account's characters (see ./index.ts).
import type { AgendaEntry, KithBinding, KithClient, ManagedTable } from '@kithtown/client'
import { siteGateway } from './gateway'
import { isKithPerson } from './names'
import { kithTableOf } from './read'
import { KithRefusal, passOn, refuse } from './refusal'

/**
 * Before a site deletes the account of `viewer` ({@link KITH_PERSON}): their
 * characters from the site go from Kith too (`names`: every one they have
 * here, cut as Kith cuts them). Throws a {@link KithRefusal} when Kith
 * could not do it, so the site keeps the account and asks the player to try
 * again. A campaign that ends meanwhile keeps who played whom in it: ask once more when the
 * account is gone, best effort. With no binding (a preview), or for somebody Kith cannot name (a test
 * account), Kith holds nothing of theirs.
 */
export async function forgetKithCharacters(
  kith: KithBinding | undefined,
  viewer: string,
  names: readonly string[]
): Promise<void> {
  if (kith === undefined || !isKithPerson(viewer)) return
  const kept = new Set(names.map(seatName).filter(name => name !== ''))
  try {
    await siteGateway(kith, viewer).forgetCharacters([...kept])
  } catch (error) {
    throw passOn(error)
  }
}

export type KithIntent = 'in' | 'maybe' | 'out'

/** The answers a player may give a session. */
export const KITH_INTENTS: ReadonlySet<string> = new Set<KithIntent>(['in', 'maybe', 'out'])

/**
 * The viewer's in, maybe or out for the linked Kith table's next session
 * (`campaignId`, null when the site's game has none); answers the table again.
 * Refuses `notLinked`, `unreachable`, `notNext` or Kith's own `kith`. A
 * table Kith won't read back is `unreachable` either way (`managedTable` does
 * not tell refusing from away): the site's words ask them to try again.
 */
export async function answerKithSession(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null,
  sessionId: string,
  intent: KithIntent
): Promise<ManagedTable> {
  if (campaignId === null) throw refuse('notLinked')
  if (kith === undefined) throw refuse('unreachable')
  const client = siteGateway(kith, viewer)
  const table = await kithTableOf(client, campaignId)
  if (table === null) throw refuse('unreachable')
  if (table.next?.sessionId !== sessionId) throw refuse('notNext')
  // Kith would take it, and a late Out puts the evening on hold in the middle of it.
  if (table.next.startsAt * 1000 <= Date.now())
    throw new KithRefusal('kith', 409, 'That session has already started.')
  try {
    await client.rsvp(sessionId, { intent })
  } catch (error) {
    throw passOn(error)
  }
  // Kith has the answer; if it can't be read back, say the table as it was, answered.
  const after = await kithTableOf(client, campaignId)
  return after ?? { ...table, next: answered(table.next, intent) }
}

/** The session as the viewer's answer leaves it: their intent, and the tally moved to match. */
function answered(next: AgendaEntry, intent: KithIntent): AgendaEntry {
  const tally = { ...next.tally }
  const before = next.myIntent
  if (before === intent) return next
  if (before === null) tally.noReply = Math.max(0, tally.noReply - 1)
  else tally[before] = Math.max(0, tally[before] - 1)
  tally[intent] += 1
  // What the answer does to the rule Kith decides by, so a card can't contradict it.
  // Somebody else's Out may not count, and only Kith knows when a hold is over.
  const { rule, required } = next.quorum
  const saidIn = next.quorum.saidIn + (intent === 'in' ? 1 : 0) - (before === 'in' ? 1 : 0)
  const saidOut = Math.max(
    0,
    next.quorum.saidOut + (intent === 'out' ? 1 : 0) - (before === 'out' ? 1 : 0)
  )
  const vetoed = rule === 'unanimous' && intent === 'out'
  const met =
    rule === 'unanimous' ? next.quorum.met && !vetoed : required !== null && saidIn >= required
  // The In that reaches the count confirms it, on hold or not.
  const confirms = rule === 'quorum' && met && !next.quorum.met
  const state = confirms ? 'CONFIRMED' : next.state
  return {
    ...next,
    state,
    myIntent: intent,
    tally,
    quorum: {
      ...next.quorum,
      state,
      saidIn,
      saidOut,
      met,
      confirmed: confirms || next.quorum.confirmed
    },
    inJeopardy: !confirms && (next.inJeopardy || vetoed)
  }
}

/** Kith's limit on a character's name (`CHARACTER_LIMITS` in Kith's hub). */
const KITH_NAME_LIMIT = 80

/** A character's name as a seat keeps it: trimmed again once cut, so the two compare equal. */
const seatName = (name: string): string => name.trim().slice(0, KITH_NAME_LIMIT).trim()

/** The stop sign's half of Kith's gateway, for a site: refusals as {@link KithRefusal}. */
async function stopCall<T>(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null,
  call: (client: KithClient, campaignId: string) => Promise<T>
): Promise<T> {
  if (campaignId === null) throw refuse('notLinked')
  if (kith === undefined) throw refuse('unreachable')
  try {
    return await call(siteGateway(kith, viewer), campaignId)
  } catch (error) {
    throw passOn(error)
  }
}

/**
 * The stop sign, pressed for the linked Kith table: Kith runs it for every
 * site. `id` is the site's own for the press ({@link StopState}). Refuses
 * `notLinked`, `unreachable` or Kith's own `kith`.
 */
export function pressKithStop(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null,
  id?: string
): Promise<Awaited<ReturnType<KithClient['stop']>>> {
  return stopCall(kith, viewer, campaignId, (client, campaign) => client.stop(campaign, id))
}

/** The presses taken down on the site ({@link liftStop}), taken down on Kith too. Refuses as {@link pressKithStop}. */
export async function resumeKithStop(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null,
  ids: readonly string[]
): Promise<void> {
  await stopCall(kith, viewer, campaignId, (client, campaign) => client.resume(campaign, ids))
}
