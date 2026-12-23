import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { personFrom } from './people.ts'
import { adminUser, ownerOf } from '../discord/admin-dm.ts'
import type { ClockOf } from '../campaigns/clock.ts'
import type { Env } from '../env.ts'
import { DEFAULT_FROM, localTime, reminderAddressOf } from '../notify/email-reminders.ts'
import type { PersonId } from '../people.ts'
import { isOff } from '../privacy/switch-off.ts'
import { claimOrRetry, record, release } from '../projection/publications.ts'
import type { GameKind } from './safety.ts'
import { gmsOf } from './stop-now.ts'

/** Who pressed it, as the GM reads it, and whether they are somebody the GM may not know. */
export async function presserOf(
  env: Env,
  press: { userId: PersonId; visitor: boolean }
): Promise<string> {
  const name = await presserName(env, press.userId)
  return press.visitor ? `${name}, who isn’t on the roster,` : name
}

/** "Ada (@ada)". */
async function presserName(env: Env, userId: PersonId): Promise<string> {
  const user = await db(env).select().from(schema.users).where(eq(schema.users.id, userId)).get()
  if (!user) return 'Someone'
  return `${personFrom(user).name}${user.username ? ` (@${user.username})` : ''}`
}

/**
 * Who hears of a press beyond the channel, and whether they learn who it was:
 * only the campaign's GM at the time does (Jrvs, 2026-12-22). Another GM, or
 * whoever runs the circle where there is no GM at all, hears without the name.
 * Nobody when the only GM pressed it: word of that to anybody else would say who.
 */
export async function whoHears(
  env: Env,
  press: { gameKind: GameKind; gameId: string; userId: PersonId; gmUserId: PersonId | null },
  circleId: string
): Promise<{ to: PersonId; named: boolean } | undefined> {
  const gms = await gmsOf(env, { kind: press.gameKind, id: press.gameId })
  const gm = gms.find(id => id === press.gmUserId)
  if (gm) return { to: gm, named: true }
  const other = gms.find(id => id !== press.userId)
  if (other) return { to: other, named: false }
  if (gms.length > 0) return undefined
  const runs = [await adminUser(env, circleId), await ownerOf(env, circleId)]
  const to = runs.find(id => id !== undefined && id !== press.userId)
  return to && { to, named: false }
}

/** Whose clock its emails fall back to, for somebody whose own Kith doesn't know. */
export const clockOfGame = (game: { circleId: string; timezone?: string | null }): ClockOf => ({
  timezone: game.timezone ?? null,
  circleId: game.circleId
})

export const addressFor = async (env: Env, gm: PersonId): Promise<string | null> =>
  (await isOff(env, gm)) ? null : reminderAddressOf(env, gm)

/**
 * Tell somebody else who runs the circle, once, that the GM couldn't be
 * reached. Not who pressed it: that was promised to the GM alone. Throws what
 * is worth trying again.
 */
export async function emailStandIn(
  env: Env,
  press: {
    id: string
    game: { name: string; circleId: string; timezone?: string | null }
    /** What its site calls the sign (`namingOf`). */
    naming: { xCard?: boolean | undefined }
    not: readonly PersonId[]
    lines: readonly string[]
    at: number
  }
): Promise<void> {
  const { name, circleId } = press.game
  const to = await standInFor(env, circleId, press.not)
  if (!to) return
  const at = await localTime(env, press.at, to.person, clockOfGame(press.game))
  await emailOnce(env, press.id, 'stand-in', {
    to: to.address,
    subject: `${press.naming.xCard ? 'X Card' : 'Stop sign'} pressed: ${name}`,
    text: [
      `Somebody pressed the ${press.naming.xCard ? 'X Card' : 'stop sign'} for ${name} at ${at}.`,
      '',
      'Kith.town hasn’t been able to reach its GM by email or Discord, so please tell them.',
      '',
      ...press.lines
    ].join('\n')
  })
}

/**
 * One of a press's emails, once, however many deliveries run at a time. Returns
 * when it has gone, and throws while it hasn't: one whose run died part way is
 * sent by the next.
 */
export async function emailOnce(
  env: Env,
  pressId: string,
  label: 'gm' | 'stand-in',
  mail: { to: string; subject: string; text: string }
): Promise<void> {
  if (!env.EMAIL) throw new Error('email isn’t set up yet (the EMAIL binding)')
  const ref = {
    surface: 'email',
    kind: 'message',
    targetId: `stop-sign:${pressId}`,
    label
  } as const
  if (!(await claimOrRetry(env, ref)).mine) return
  try {
    await env.EMAIL.send({
      from: { name: 'Kith.town', email: env.EMAIL_FROM ?? DEFAULT_FROM },
      ...mail
    })
  } catch (error) {
    await release(env, ref)
    throw error
  }
  await record(env, ref, 'sent')
}

/** Somebody else who runs the circle and can be emailed, for a GM no DM or email reaches. */
async function standInFor(
  env: Env,
  circleId: string,
  not: readonly PersonId[]
): Promise<{ person: PersonId; address: string } | null> {
  for (const person of [await adminUser(env, circleId), await ownerOf(env, circleId)]) {
    const address = person && !not.includes(person) ? await addressFor(env, person) : null
    if (person && address) return { person, address }
  }
  return null
}
