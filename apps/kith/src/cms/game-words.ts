import { and, eq, inArray, sql } from 'drizzle-orm'
import { circleOf } from '../circles/index.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { GAME_SITES, SITE_IDS } from '../game-sites.ts'
import type { PersonId } from '../people.ts'
import { MEDIA_KEY } from './media.ts'

/**
 * A campaign's own words, as its Settings edit them: what its page says about it
 * (docs/CMS.md). They are its people's to write: whoever may act in the campaign
 * (`canAct`), never site copy, which is code (src/site-copy.ts).
 *
 * They are the `games` entry of the words table whose slug is the campaign's id.
 */
export interface GameWords {
  tagline: string | null
  system: string | null
  /** Markdown. */
  pitch: string | null
  heroUrl: string | null
  /** A campaign's crest, shown beside its name. */
  logoUrl: string | null
  soundUrl: string | null
}

export const GAME_WORD_LIMITS = { tagline: 140, system: 80, pitch: 8000 } as const
/** Where each word is kept in an entry's `data`. */
const KEY = {
  tagline: 'tagline',
  system: 'system',
  pitch: 'pitch',
  heroUrl: 'hero',
  logoUrl: 'cover',
  soundUrl: 'sound'
} as const satisfies Record<keyof GameWords, string>
const FIELDS = Object.keys(KEY) as (keyof GameWords)[]

/**
 * Whether anybody wrote words for a campaign (`?1`), as SQL. A game site's own game as its system
 * is no one's writing: Kith names it as it links them (`src/sites/linking.ts`).
 */
export const SAID_SOMETHING = `EXISTS (SELECT 1 FROM words w, json_each(w.data) said
  WHERE w.collection = 'games' AND w.slug = ?1
    AND said.key IN (${Object.values(KEY)
      .map(key => `'${key}'`)
      .join(', ')})
    AND coalesce(trim(said.value), '') != ''
    AND NOT (said.key = 'system' AND said.value IN (${SITE_IDS.map(site => `'${GAME_SITES[site].game}'`).join(', ')})))`

export class InvalidWords extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidWords'
  }
}

type Campaign = Pick<typeof schema.campaigns.$inferSelect, 'id' | 'circleId'>

function wordsIn(data: Record<string, unknown> = {}): GameWords {
  const said = (field: keyof GameWords) => {
    const value = data[KEY[field]]
    return typeof value === 'string' && value !== '' ? value : null
  }
  return {
    tagline: said('tagline'),
    system: said('system'),
    pitch: said('pitch'),
    heroUrl: said('heroUrl'),
    logoUrl: said('logoUrl'),
    soundUrl: said('soundUrl')
  }
}

/** What each campaign's page says about it, by id: read for all of them at once. */
export async function wordsOfCampaigns(
  env: Env,
  ids: readonly string[]
): Promise<Map<string, GameWords>> {
  const { words } = schema
  const rows = await Promise.all(
    chunks([...ids]).map(some =>
      db(env)
        .select({ slug: words.slug, data: words.data })
        .from(words)
        .where(and(eq(words.collection, 'games'), inArray(words.slug, some)))
        .all()
    )
  )
  const kept = new Map(rows.flat().map(row => [row.slug, row.data]))
  return new Map(ids.map(id => [id, wordsIn(kept.get(id))]))
}

/** What the campaign's page says about it now. */
export async function gameWordsOf(env: Env, { id }: { id: string }): Promise<GameWords> {
  return (await wordsOfCampaigns(env, [id])).get(id)!
}

/** A string, trimmed; empty or null clears it. */
function text(value: unknown, key: string, max: number): string | null {
  if (value === null) return null
  if (typeof value !== 'string') throw new InvalidWords(`${key} is text`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new InvalidWords(`${key} is at most ${max} characters`)
  return trimmed || null
}

/** A file uploaded to Kith (`/media/<key>`) or an https link; empty or null clears it. */
function link(value: unknown, key: string): string | null {
  const v = text(value, key, 2000)
  if (v === null) return null
  if (v.startsWith('/media/') && MEDIA_KEY.test(v.slice('/media/'.length))) return v
  try {
    const parsed = new URL(v)
    if (parsed.protocol === 'https:' && parsed.hostname) return parsed.href
  } catch {
    // Not a URL at all: refused below.
  }
  throw new InvalidWords(`${key} is an https link or a file uploaded to Kith.town`)
}

/** Saves the fields given (a missing field is left as it is) and answers what the page says now. */
export async function putGameWords(
  env: Env,
  campaign: Campaign,
  patch: Partial<Record<keyof GameWords, unknown>>,
  actor: PersonId
): Promise<GameWords> {
  const now = await gameWordsOf(env, campaign)
  const next: GameWords = { ...now }
  if (patch.tagline !== undefined)
    next.tagline = text(patch.tagline, 'tagline', GAME_WORD_LIMITS.tagline)
  if (patch.system !== undefined)
    next.system = text(patch.system, 'system', GAME_WORD_LIMITS.system)
  if (patch.pitch !== undefined) next.pitch = text(patch.pitch, 'pitch', GAME_WORD_LIMITS.pitch)
  if (patch.heroUrl !== undefined) next.heroUrl = link(patch.heroUrl, 'heroUrl')
  if (patch.logoUrl !== undefined) next.logoUrl = link(patch.logoUrl, 'logoUrl')
  if (patch.soundUrl !== undefined) next.soundUrl = link(patch.soundUrl, 'soundUrl')

  const changed = FIELDS.filter(f => next[f] !== now[f])
  if (changed.length === 0) return now

  // Each field is set in place, so two saves of different fields at once both stand.
  let data = sql`${schema.words.data}`
  for (const field of changed) data = sql`json_set(${data}, ${`$.${KEY[field]}`}, ${next[field]})`
  const d = db(env)
  await d.batch([
    d
      .insert(schema.words)
      .values({
        collection: 'games',
        slug: campaign.id,
        circleId: circleOf(campaign),
        data: Object.fromEntries(FIELDS.map(field => [KEY[field], next[field]]))
      })
      .onConflictDoUpdate({
        target: [schema.words.collection, schema.words.slug],
        set: { data, updatedAt: sql`(unixepoch())` }
      }),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'campaign.words',
      targetType: 'campaign',
      targetId: campaign.id,
      detail: { changed, after: Object.fromEntries(changed.map(f => [f, next[f]])) }
    })
  ])
  // Read back, so a field another save just wrote shows too.
  return gameWordsOf(env, campaign)
}
