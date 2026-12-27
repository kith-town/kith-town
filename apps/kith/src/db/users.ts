import { eq, inArray, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { renamePerson } from '../people-move.ts'
import { type DiscordId, discordIdIn, type PersonId, personIdFor } from '../people.ts'
import { db, schema } from './index.ts'
import type { InteractionUser } from '../discord/types.ts'

/**
 * Somebody new with this Discord. Their id is for good: the sign-in account
 * they were born with there, where they have one, or a new one, which their
 * account takes when they sign in (`kithAccount`). Whatever is written down
 * under the Discord id itself becomes theirs in the same batch: what outlived
 * a Delete permanently (`src/privacy/delete.ts`), or was named by it before Kith
 * had anybody to name.
 */
async function newPerson(env: Env, discordId: DiscordId): Promise<PersonId> {
  const account = await env.DB.prepare(
    `SELECT account_id AS id FROM sign_in_accounts WHERE discord_id = ?
       AND account_id NOT IN (SELECT person_id FROM users)`
  )
    .bind(discordId)
    .first<{ id: PersonId }>()
  const id = account?.id ?? crypto.randomUUID()
  try {
    await env.DB.batch([
      env.DB.prepare(newUser({ id: '?1', discordId: '?2', feedToken: '?3' })).bind(
        id,
        discordId,
        mintFeedToken()
      ),
      ...renamePerson(env, personIdFor(discordId), id)
    ])
    return id
  } catch (error) {
    // Two at once: the other made them.
    const made = (await peopleOfDiscord(env, [discordId])).get(discordId)
    if (made === undefined) throw error
    return made
  }
}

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
  const seen = async () =>
    (
      await db(env)
        .update(schema.users)
        .set({
          username: actor.username,
          globalName: actor.global_name ?? null,
          ...avatar,
          updatedAt: sql`(unixepoch())`
        })
        .where(eq(schema.users.discordId, actor.id))
        .returning({ id: schema.users.id })
    )[0]?.id
  const known = await seen()
  if (known) return known
  const person = await newPerson(env, actor.id)
  return (await seen()) ?? person
}

/** Somebody acting: as Discord names them in a click, or a person Kith already has a row for. */
export type Actor = InteractionUser | { person: PersonId }

/** Who that is. Somebody from Discord is remembered on the way, so rows may name them. */
export async function actingPerson(env: Env, actor: Actor): Promise<PersonId> {
  return 'person' in actor ? actor.person : rememberUser(env, actor)
}

/**
 * The person an id names, with a row to hang things on: a Discord id nobody
 * is kept under yet (put on a roster, or named by a game site, before they have
 * ever clicked anything) gets somebody new, with no names. The names are a
 * cache, and Kith learns them the first time that person speaks to it.
 */
export async function ensureUser(env: Env, named: PersonId): Promise<PersonId> {
  const person = await currentPerson(env, named)
  if (await getUser(env, person)) return person
  const discordId = discordIdIn(person)
  if (discordId !== null) return newPerson(env, discordId)
  // Signed up by email or Google, and never on Kith's own pages: as their first visit makes them.
  await env.DB.prepare(
    `${newUser(WELCOME)} FROM sign_in_accounts
     WHERE account_id = ? AND (password_email IS NULL OR email_verified_at IS NOT NULL)
     ON CONFLICT DO NOTHING`
  )
    .bind(mintFeedToken(), person)
    .run()
  return person
}

/** What a new row holds, each as SQL; what is left out takes the column's default. */
interface NewUser {
  id: string
  feedToken: string
  discordId?: string
  globalName?: string
  dmState?: string
  bot?: string
}

/**
 * SQL making a `users` row, to end as a select does (`FROM`, `WHERE`). It names no
 * columns, so it goes in table order: the key has one name in this release and another
 * in the next (migration 0089), and either release's code must be able to write one.
 * So `users` can gain no column until that next release names them again.
 */
export const newUser = (row: NewUser): string => {
  const { id, feedToken, discordId = 'null', globalName = 'null' } = row
  const { dmState = "'unknown'", bot = 'null' } = row
  return `INSERT INTO users SELECT ${id}, null, ${globalName}, ${feedToken}, ${dmState},
    unixepoch(), unixepoch(), null, 1, ${bot}, 0, ${discordId}, null, null, null`
}

/**
 * The row of somebody without Discord, from their sign-in account: nobody to DM
 * (dm_state closed: their Inbox is where Kith reaches them), and not a Discord
 * bot (bot 0: Discord is never asked about them).
 */
export const WELCOME: NewUser = {
  id: 'sign_in_accounts.account_id',
  globalName: 'sign_in_accounts.name',
  feedToken: '?',
  dmState: "'closed'",
  bot: '0'
}

/** The person a Discord account is, or that Discord id while Kith holds nobody for it. */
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
