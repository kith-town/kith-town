import { eq, inArray, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { type DiscordId, discordIdIn, type PersonId, personIdFor } from '../people.ts'
import { db, schema } from './index.ts'
import type { InteractionUser } from '../discord/types.ts'

/**
 * Somebody seen on Discord, kept: their row made or brought up to date, and
 * the person it is. The names are a cache that every interaction refreshes,
 * because a display name can change under us and Kith must never treat its copy
 * as the truth.
 *
 * The feed token is minted once and never rotated here — a calendar client
 * cannot re-subscribe on its own, so changing it silently would break a feed.
 */
export async function rememberUser(env: Env, actor: InteractionUser): Promise<PersonId> {
  // Only a sighting that carries the avatar may change it, so an interaction
  // that omits the field never blanks the one sign-in stored.
  const avatar = actor.avatar === undefined ? {} : { avatar: actor.avatar }
  const row = await db(env)
    .insert(schema.users)
    .values({
      id: personIdFor(actor.id),
      discordId: actor.id,
      username: actor.username,
      globalName: actor.global_name ?? null,
      feedToken: mintFeedToken(),
      ...avatar
    })
    .onConflictDoUpdate({
      target: schema.users.discordId,
      set: {
        username: actor.username,
        globalName: actor.global_name ?? null,
        ...avatar,
        updatedAt: sql`(unixepoch())`
      }
    })
    .returning({ id: schema.users.id })
    .get()
  return row.id
}

/** Somebody acting: as Discord names them in a click, or a person Kith already has a row for. */
export type Actor = InteractionUser | { person: PersonId }

/** Who that is. Somebody from Discord is remembered on the way, so rows may name them. */
export async function actingPerson(env: Env, actor: Actor): Promise<PersonId> {
  return 'person' in actor ? actor.person : rememberUser(env, actor)
}

/** The person a Discord account is, or the id they will have once Kith keeps them. */
export async function personOfDiscord(env: Env, discordId: DiscordId): Promise<PersonId> {
  const row = await db(env)
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.discordId, discordId))
    .get()
  return row?.id ?? personIdFor(discordId)
}

/**
 * Who an id written down a while ago is now: a job's, or a button's on a
 * Discord post. An id they had before (merged, or converted to a permanent one,
 * #360) is in `person_ids`; a Discord id nobody was ever kept under is whoever
 * has that Discord.
 */
export async function currentPerson(env: Env, written: PersonId): Promise<PersonId> {
  if (await getUser(env, written)) return written
  const discordId = discordIdIn(written)
  // Whoever has the Discord now, before anybody who once did.
  const holder = discordId && (await peopleOfDiscord(env, [discordId])).get(discordId)
  if (holder) return holder
  const now = await db(env)
    .select({ id: schema.personIds.userId })
    .from(schema.personIds)
    .where(eq(schema.personIds.oldId, written))
    .get()
  return now?.id ?? written
}

/** Those of these Discord accounts Kith has a row for, and who each is. */
export async function peopleOfDiscord(
  env: Env,
  discordIds: DiscordId[]
): Promise<Map<DiscordId, PersonId>> {
  if (discordIds.length === 0) return new Map()
  const rows = await db(env)
    .select({ id: schema.users.id, discordId: schema.users.discordId })
    .from(schema.users)
    .where(inArray(schema.users.discordId, discordIds))
    .all()
  return new Map(rows.flatMap(row => (row.discordId ? [[row.discordId, row.id] as const] : [])))
}

/** The Discord account to reach somebody at, or null for somebody without one. */
export async function discordOf(env: Env, person: PersonId): Promise<DiscordId | null> {
  const row = await db(env)
    .select({ discordId: schema.users.discordId })
    .from(schema.users)
    .where(eq(schema.users.id, person))
    .get()
  return row ? row.discordId : discordIdIn(person)
}

export function getUser(env: Env, person: PersonId) {
  return db(env).select().from(schema.users).where(eq(schema.users.id, person)).get()
}

/** 160 bits, base32hex, unguessable — the only credential an ICS subscriber has. */
export function mintFeedToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20))
  const alphabet = '0123456789abcdefghijklmnopqrstuv'
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  return out
}
