import type { Env } from '../env.ts'
import { circleById } from '../circles/index.ts'
import { isNotNull } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { SETTING_KEYS, getSetting, getSettings } from '../db/settings.ts'
import { throughGovernor } from './governor.ts'
import type { PersonId } from '../people.ts'
import { isClosedDm, postMessage, sharesNoServer } from './rest.ts'
import { openDmTo } from './to-person.ts'
import { claim, onceNonce, record, release, retakeUnfinished } from '../projection/publications.ts'
import { gmOf } from '../campaigns/roster.ts'
import type { MessagePayload } from '../attendance/render.ts'
import { isOff } from '../privacy/switch-off.ts'

/**
 * DM is how Kith talks to whoever runs a game (Jrvs, 2026-11-24: "DM the main
 * way to communicate with me"). Admin goes to the person who answers for a
 * game: a campaign's GM, and for anything without one, the admin named in
 * Settings. A player is DMed only with what is theirs: a survey, and a table's
 * reminders when its GM turned those on (`src/attendance/player-dm.ts`).
 */
export async function runnerOf(
  env: Env,
  { campaignId }: { campaignId?: string | null }
): Promise<PersonId | undefined> {
  return campaignId ? gmOf(env, campaignId) : undefined
}

/** Whoever runs a circle, from its Settings: nobody while their account is switched off. */
export async function adminUser(env: Env, circleId: string): Promise<PersonId | undefined> {
  const admin = await getSetting<PersonId>(env, SETTING_KEYS.adminUserId, circleId)
  return admin && !(await isOff(env, admin)) ? admin : undefined
}

/**
 * Who is asked about a campaign with no GM: the admin its circle's Settings
 * name, or whoever runs the circle when they name nobody.
 */
export async function askedForCircle(env: Env, circleId: string): Promise<PersonId | undefined> {
  return (await adminUser(env, circleId)) ?? (await ownerOf(env, circleId))
}

/**
 * The circles whose asks are this person's, in one read of them all: `admin`
 * where `adminUser` is them, and `owner` where nobody is named and
 * `askedForCircle` falls to them as whoever runs it.
 */
export async function circlesAskedOf(
  env: Env,
  person: PersonId
): Promise<{ admin: ReadonlySet<string>; owner: ReadonlySet<string> }> {
  const { circles, users } = schema
  const [rows, off] = await Promise.all([
    db(env).select({ id: circles.id, ownerUserId: circles.ownerUserId }).from(circles).all(),
    db(env).select({ id: users.id }).from(users).where(isNotNull(users.offAt)).all()
  ])
  const named = await getSettings<PersonId>(
    env,
    SETTING_KEYS.adminUserId,
    rows.map(row => row.id)
  )
  const switchedOff = new Set(off.map(user => user.id))
  const admin = new Set<string>()
  const owner = new Set<string>()
  if (switchedOff.has(person)) return { admin, owner }
  for (const { id, ownerUserId } of rows) {
    const who = named.get(id)
    if (who === person) admin.add(id)
    else if (ownerUserId === person && (!who || switchedOff.has(who))) owner.add(id)
  }
  return { admin, owner }
}

/** Whoever made a circle: nobody while their account is switched off. */
export async function ownerOf(env: Env, circleId: string): Promise<PersonId | undefined> {
  const owner = (await circleById(env, circleId))?.ownerUserId
  return owner && !(await isOff(env, owner)) ? owner : undefined
}

export type DmOnce =
  | { outcome: 'sent'; messageId: string }
  /** `sent` when it is known to have gone: not while another run is still at it, or has just died at it. */
  | { outcome: 'already'; sent: boolean }
  /** `forNow` when no server joins them to the bot, theirs or the circle's, which can change. */
  | { outcome: 'closed'; forNow: boolean }

/**
 * One DM, once: claimed in the publications ledger under `targetId`/`label`
 * before the call and recorded after it. Closed DMs (`isClosedDm`) let the claim go
 * and answer `closed`, so the caller can fall back. Anything else lets the
 * claim go and throws, so the job's retry asks again: a second DM after a lost
 * response is a small price next to a claim with nothing behind it.
 */
export async function dmOnce(
  env: Env,
  {
    to,
    targetId,
    label,
    payload,
    circleId
  }: {
    to: PersonId
    targetId: string
    label: string
    payload: MessagePayload
    /** The circle the DM is about, whose server's governor it queues behind. */
    circleId: string
  }
): Promise<DmOnce> {
  // Nothing goes to an account switched off; the caller falls back as for closed DMs.
  if (await isOff(env, to)) return { outcome: 'closed', forNow: true }
  const guildId = await getSetting<string>(env, SETTING_KEYS.guildId, circleId)
  if (!guildId) return { outcome: 'closed', forNow: true }
  const ref = { surface: 'discord', kind: 'message', targetId, label } as const
  const { mine, publication } = await claim(env, ref)
  if (!mine && publication.remoteId !== null) return { outcome: 'already', sent: true }
  // One whose run died part way is taken over once that run can't still be at it.
  if (!mine && !(await retakeUnfinished(env, ref))) return { outcome: 'already', sent: false }
  try {
    const messageId = await throughGovernor(env, guildId, async () => {
      const dm = await openDmTo(env, to)
      return (await postMessage(env, dm.id, { ...payload, ...(await onceNonce(ref)) })).id
    })
    await record(env, ref, messageId)
    return { outcome: 'sent', messageId }
  } catch (error) {
    await release(env, ref)
    if (isClosedDm(error)) return { outcome: 'closed', forNow: sharesNoServer(error) }
    throw error
  }
}
