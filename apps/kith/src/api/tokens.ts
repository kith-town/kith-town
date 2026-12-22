import type { PersonId } from '../people.ts'
import { and, asc, eq, isNull } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'

/**
 * API tokens (phase 13): a person makes one on their Account page, and any program
 * holding it reads `api.kith.town/v1` as them, through the token door
 * (`src/api/token-door.ts`). Kith keeps only each token's SHA-256, so a token
 * is shown once, when it is made, and a lost one is revoked and made again.
 */

/** Every token starts so, so a leaked one is easy to recognise and scan for. */
export const TOKEN_PREFIX = 'kith_'
/** Enough for every program somebody runs; past it, revoke one first. */
export const MAX_TOKENS = 10
/** `lastUsedAt` is kept to the hour, so a busy token isn't a write per request. */
const USED_GRAIN = 3600

export interface TokenView {
  id: string
  name: string
  createdAt: number
  lastUsedAt: number | null
}

export type MintOutcome =
  | { ok: true; token: string; view: TokenView }
  | { ok: false; reason: 'unknown' | 'too-many' }

function randomText(bytes: number): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...raw))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

const view = (row: typeof schema.apiTokens.$inferSelect): TokenView => ({
  id: row.id,
  name: row.name,
  createdAt: row.createdAt,
  lastUsedAt: row.lastUsedAt
})

/** One person's tokens, oldest first, without the tokens themselves. */
export async function tokensOf(env: Env, userId: PersonId): Promise<TokenView[]> {
  const rows = await db(env)
    .select()
    .from(schema.apiTokens)
    .where(eq(schema.apiTokens.userId, userId))
    .orderBy(asc(schema.apiTokens.createdAt), asc(schema.apiTokens.id))
  return rows.map(view)
}

/** A new token for somebody Kith knows. The token is in the answer and nowhere else. */
export async function mintToken(env: Env, userId: PersonId, name: string): Promise<MintOutcome> {
  const d = db(env)
  const user = await d
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .get()
  if (!user) return { ok: false, reason: 'unknown' }
  const token = `${TOKEN_PREFIX}${randomText(32)}`
  const id = randomText(9)
  // The count and the insert are one statement, so two at once can't both pass the limit.
  const made = await env.DB.prepare(
    `INSERT INTO api_tokens (id, user_id, name, hash)
     SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM api_tokens WHERE user_id = ?2) < ?5`
  )
    .bind(id, userId, name, await hashToken(token), MAX_TOKENS)
    .run()
  if (made.meta.changes === 0) return { ok: false, reason: 'too-many' }
  const row = await d.select().from(schema.apiTokens).where(eq(schema.apiTokens.id, id)).get()
  if (!row) return { ok: false, reason: 'too-many' }
  return { ok: true, token, view: view(row) }
}

/** Revoke one of your own tokens. Somebody else's, or none, is false. */
export async function revokeToken(env: Env, userId: PersonId, id: string): Promise<boolean> {
  const gone = await db(env)
    .delete(schema.apiTokens)
    .where(and(eq(schema.apiTokens.id, id), eq(schema.apiTokens.userId, userId)))
    .returning({ id: schema.apiTokens.id })
  return gone.length > 0
}

/**
 * Whose a token is, if it is one: the person's Discord id. Marks it used,
 * to the hour. One whose account is switched off opens nothing. Anything not shaped like a token is nobody's, unread.
 */
export async function holderOf(env: Env, token: string, now: Date): Promise<string | undefined> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 100) return undefined
  const d = db(env)
  const row = await d
    .select({
      id: schema.apiTokens.id,
      userId: schema.apiTokens.userId,
      lastUsedAt: schema.apiTokens.lastUsedAt
    })
    .from(schema.apiTokens)
    .innerJoin(schema.users, eq(schema.users.id, schema.apiTokens.userId))
    .where(and(eq(schema.apiTokens.hash, await hashToken(token)), isNull(schema.users.offAt)))
    .get()
  if (!row) return undefined
  const hour = Math.floor(now.getTime() / 1000 / USED_GRAIN) * USED_GRAIN
  if (row.lastUsedAt !== hour) {
    await d
      .update(schema.apiTokens)
      .set({ lastUsedAt: hour })
      .where(eq(schema.apiTokens.id, row.id))
  }
  return row.userId
}
