import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { discordOf } from '../db/users.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { DM_ALWAYS, DM_NEVER } from './dm-choice.ts'
import { noteNoEmail, saidNoEmail } from './email-choice.ts'
import { EMAIL_WAITS, emailRemindersOf } from './email-reminders.ts'
import { devicesOf, stopNotices } from './push-devices.ts'

export type HearBy = 'email' | 'discord' | 'here'

/** How somebody hears about sessions away from their Inbox, as the one question puts it. */
export interface Hearing {
  /**
   * What they picked. Null until they have, for a mix kept from when each was its own setting, and
   * for notifications on their devices, which only a browser on Kith.town can turn on (`devicesOf`).
   */
  by: HearBy | null
  /** Nothing need ask them any more. */
  answered: boolean
  /** Where emails go, or would. Null for somebody signed in with Discord alone. */
  address: string | null
  /** The bot could DM them. */
  discord: boolean
}

/**
 * Email picked with no address yet is kept, so emails start once they add one: until then it
 * isn't answered, and the question says what is missing.
 */
export async function hearingOf(env: Env, person: PersonId): Promise<Hearing | undefined> {
  // First: it settles a pick that was waiting for an address.
  const reminders = await emailRemindersOf(env, person)
  const user = await db(env)
    .select({ dms: schema.users.botDms })
    .from(schema.users)
    .where(eq(schema.users.id, person))
    .get()
  if (!user || !reminders) return undefined
  const { on: email, address } = reminders
  const [saidNo, discordId, devices] = await Promise.all([
    saidNoEmail(env, person),
    discordOf(env, person),
    devicesOf(env, person)
  ])
  const discord = discordId !== null
  // With none of their devices left, they hear nowhere but here, and are asked again.
  if (devices?.on) return { by: null, answered: devices.devices.length > 0, address, discord }
  const waits = email && address === null
  const other =
    !discord || user.dms === DM_NEVER ? 'here' : user.dms === DM_ALWAYS ? 'discord' : null
  const by = email ? (waits || other === 'here' ? 'email' : null) : saidNo ? other : null
  return { by, answered: email ? !waits : saidNo, address, discord }
}

/** Their answer, kept. `zone`: their browser's time zone, for the times in the emails. */
export async function hearBy(
  env: Env,
  person: PersonId,
  by: HearBy,
  zone?: string
): Promise<Hearing | undefined> {
  const now = await hearingOf(env, person)
  if (now === undefined || (by === 'discord' && !now.discord)) return now
  const { users } = schema
  const d = db(env)
  const dms =
    by === 'discord' ? { botDms: DM_ALWAYS, dmState: 'unknown' as const } : { botDms: DM_NEVER }
  await d
    .update(users)
    .set({
      // Waiting for an address, they still hear as they did.
      ...(by === 'email' && now.address === null
        ? { emailReminders: EMAIL_WAITS }
        : by === 'email'
          ? { emailReminders: 1, ...dms }
          : { emailReminders: 0, emailTimezone: null, ...dms })
    })
    .where(eq(users.id, person))
  await stopNotices(env, person)
  if (by !== 'email') await noteNoEmail(env, person)
  else if (zone !== undefined)
    await d
      .update(users)
      .set({ emailTimezone: zone })
      .where(and(eq(users.id, person), isNull(users.timezone)))
  return hearingOf(env, person)
}
