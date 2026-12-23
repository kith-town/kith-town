import { currentPerson } from '../db/users.ts'
import type { PersonId } from '../people.ts'
import { and, count, eq, isNull } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { mintId } from '../db/ids.ts'
import { slugify } from '../db/seed-sql.ts'
import { SETTING_KEYS, setSetting, settingWrites } from '../db/settings.ts'
import { inviteEverybody } from '../hub/server-invite.ts'
import { sign, verify } from '../console/cookies.ts'

/**
 * Open sign-up (phase 14): anybody signed in starts a circle, then connects
 * their Discord server to it by adding Kith's bot there.
 *
 * **Adding the bot is not signing in.** It is Discord's bot authorization
 * (`bot applications.commands`), which only somebody who may manage that
 * server can complete. Kith asks for nothing about the person in it: sign-in
 * stays `identify` alone, and Kith never asks for `guilds`. Which server it was
 * comes back with the code, and Kith learns it only by exchanging that code,
 * so a hand-made callback naming somebody else's server gets nowhere.
 */

/**
 * A person may own this many circles: one per Discord server, and some GMs
 * keep a server per game (Jrvs, 2026-12-16). Past it, ask: it is a guard, not a plan.
 */
export const MAX_OWNED_CIRCLES = 20

/** What the bot needs, and nothing more: see each bit below. */
export const BOT_PERMISSIONS = [
  1n << 0n, // CREATE_INSTANT_INVITE: invites for whoever is in a campaign
  1n << 4n, // MANAGE_CHANNELS: taking back an invite Kith made
  1n << 10n, // VIEW_CHANNEL
  1n << 11n, // SEND_MESSAGES: posts, polls, reminders
  1n << 14n, // EMBED_LINKS
  1n << 16n, // READ_MESSAGE_HISTORY: threads on its own posts
  1n << 28n, // MANAGE_ROLES: a game's role, given to its players
  1n << 33n, // MANAGE_EVENTS: its sessions' server events
  1n << 35n, // CREATE_PUBLIC_THREADS: a session's thread
  1n << 38n, // SEND_MESSAGES_IN_THREADS
  1n << 44n // CREATE_EVENTS
].reduce((all, bit) => all | bit, 0n)

const DISCORD_AUTHORIZE = 'https://discord.com/oauth2/authorize'
const DISCORD_TOKEN = 'https://discord.com/api/v10/oauth2/token'
const STATE_SECONDS = 10 * 60

export type MadeCircle = { ok: true; id: string } | { ok: false; reason: 'too-many' | 'unknown' }

/** A new circle, owned by whoever made it, with no server yet, on the clock of whoever made it when known. */
export async function makeCircle(
  env: Env,
  ownerUserId: PersonId,
  name: string,
  timezone?: string
): Promise<MadeCircle> {
  const d = db(env)
  // Somebody Kith has no record of (a cookie that outlived its account) owns nothing.
  const user = await d
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.id, ownerUserId))
    .get()
  if (!user) return { ok: false, reason: 'unknown' }
  const owned = await d
    .select({ n: count() })
    .from(schema.circles)
    .where(eq(schema.circles.ownerUserId, ownerUserId))
    .get()
  if ((owned?.n ?? 0) >= MAX_OWNED_CIRCLES) return { ok: false, reason: 'too-many' }
  const id = mintId()
  const base = slugify(name) || 'circle'
  const taken = await d
    .select({ slug: schema.circles.slug })
    .from(schema.circles)
    .where(eq(schema.circles.slug, base))
    .get()
  const make = (slug: string) =>
    [
      d.insert(schema.circles).values({ id, name, slug, ownerUserId }),
      d.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        actorUserId: ownerUserId,
        action: 'circle.create',
        targetType: 'circle',
        targetId: id,
        detail: { name, ...(timezone ? { timezone } : {}) }
      }),
      ...(timezone ? settingWrites(env, SETTING_KEYS.timezone, timezone, id) : [])
    ] as const
  try {
    await d.batch(make(taken ? `${base}-${id.slice(0, 6)}` : base))
  } catch (error) {
    // Somebody took the same name a moment ago: the slug is unique, so this one gets the id's mark.
    if (taken || !String(error).includes('UNIQUE')) throw error
    await d.batch(make(`${base}-${id.slice(0, 6)}`))
  }
  return { ok: true, id }
}

/** Where to send somebody to add the bot to a server, for this circle. */
export function connectUrl(env: Env, origin: string, state: string): string {
  const url = new URL(DISCORD_AUTHORIZE)
  url.searchParams.set('client_id', env.DISCORD_APPLICATION_ID)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('redirect_uri', connectRedirect(origin))
  url.searchParams.set('scope', 'bot applications.commands')
  url.searchParams.set('permissions', BOT_PERMISSIONS.toString())
  url.searchParams.set('integration_type', '0')
  url.searchParams.set('state', state)
  return url.toString()
}

export const connectRedirect = (origin: string): string => `${origin}/console/connect/callback`

/** A ten-minute state naming the circle and who asked, so the callback is theirs alone. */
export async function issueConnectState(
  env: Env,
  circleId: string,
  userId: PersonId,
  now: Date
): Promise<string> {
  const payload = `${circleId}.${userId}.${Math.floor(now.getTime() / 1000) + STATE_SECONDS}`
  return `${payload}.${await sign(env, 'connect', payload)}`
}

export async function readConnectState(
  env: Env,
  state: string | undefined,
  now: Date
): Promise<{ circleId: string; userId: PersonId } | undefined> {
  const parts = (state ?? '').split('.')
  if (parts.length !== 4) return undefined
  const [circleId, userId, expiresAt, signature] = parts as [string, string, string, string]
  if (!/^[0-9a-v]+$/.test(circleId) || !/^[\w:-]+$/.test(userId) || !/^\d+$/.test(expiresAt))
    return undefined
  if (!(await verify(env, 'connect', `${circleId}.${userId}.${expiresAt}`, signature)))
    return undefined
  if (Number(expiresAt) <= Math.floor(now.getTime() / 1000)) return undefined
  return { circleId, userId: await currentPerson(env, userId) }
}

/** The server a bot authorization added Kith to, learned by exchanging its code. */
export async function serverOfCode(
  env: Env,
  origin: string,
  code: string
): Promise<{ id: string; name: string } | undefined> {
  const response = await fetch(DISCORD_TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: connectRedirect(origin),
      client_id: env.DISCORD_APPLICATION_ID,
      client_secret: env.DISCORD_CLIENT_SECRET
    })
  })
  if (!response.ok) return undefined
  const body = (await response.json()) as { guild?: { id?: unknown; name?: unknown } }
  const id = body.guild?.id
  return typeof id === 'string' && /^\d+$/.test(id)
    ? { id, name: typeof body.guild?.name === 'string' ? body.guild.name : '' }
    : undefined
}

export type Connected = 'connected' | 'taken' | 'already'

/**
 * Put a server on a circle that has none. A server is one circle's (Phase 9),
 * so one that already has a circle is refused, and a circle keeps the server
 * it was first given.
 */
export async function connectServer(
  env: Env,
  circleId: string,
  guildId: string,
  actor: PersonId
): Promise<Connected> {
  const d = db(env)
  const owner = await d
    .select({ id: schema.circles.id })
    .from(schema.circles)
    .where(eq(schema.circles.guildId, guildId))
    .get()
  if (owner) return owner.id === circleId ? 'connected' : 'taken'
  const bare = await d
    .select({ id: schema.circles.id })
    .from(schema.circles)
    .where(and(eq(schema.circles.id, circleId), isNull(schema.circles.guildId)))
    .get()
  if (!bare) return 'already'
  try {
    await setSetting(env, SETTING_KEYS.guildId, guildId, circleId)
  } catch (error) {
    // Another circle was given this server a moment ago: circles.guild_id is unique.
    const now = await d
      .select({ id: schema.circles.id })
      .from(schema.circles)
      .where(eq(schema.circles.guildId, guildId))
      .get()
    if (now && now.id !== circleId) return 'taken'
    throw error
  }
  await d.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: actor,
    action: 'circle.connect',
    targetType: 'circle',
    targetId: circleId,
    detail: { guildId }
  })
  // Whoever is in its campaigns already is invited to it.
  await inviteEverybody(env, circleId)
  return 'connected'
}
