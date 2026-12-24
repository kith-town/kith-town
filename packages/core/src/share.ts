/**
 * Public share links that are derived, not stored: an owner marks a thing
 * Public (a flag beside it), and its link is worked out from its id and name,
 * `/p/pilot/rook-vance-0a1b2c3d4e5f`. Turning the flag off withdraws the one
 * link everywhere at once; there is no table of links to keep.
 *
 * The last segment is the name as a slug, then the first
 * {@link SHORT_ID_LENGTH} hex digits of the thing's UUID. Only the hex digits
 * address anything: the slug is decoration, so a rename never breaks a link. A
 * full id still works as the segment, so links made before short ones resolve.
 * Forty-eight bits mean you can read one you hold the link for, but cannot
 * find one by guessing, so ids must be random (UUID v4, `crypto.randomUUID()`):
 * the leading digits of a v1, v6 or v7 UUID are a timestamp.
 *
 * The other model, a random token per link in a D1 table, is
 * `@kithtown/worker/backup`'s `shares`. A site picks one.
 *
 * Imports nothing, so a Discord bot or a browser bundle can read it.
 */

/** Who can see a shared thing: only its owner, its group (a game's crew), or anyone with the link. */
export type Visibility = 'private' | 'game' | 'link'

/**
 * A thing's visibility from its Public flag and whether its group can read
 * it: Public wins, then the group, then only its owner.
 */
export function visibilityOf(args: { isPublic: boolean; groupCanRead: boolean }): Visibility {
  if (args.isPublic) return 'link'
  return args.groupCanRead ? 'game' : 'private'
}

/** Hex digits of the id a short segment carries. */
export const SHORT_ID_LENGTH = 12

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SHORT_TAIL = new RegExp(`(?:^|-)([0-9a-f]{${SHORT_ID_LENGTH}})$`, 'i')
const SLUG_MAX = 40

/**
 * A name as a share slug: `Rook "Ironside" Vance` is `rook-ironside-vance`.
 * At most 40 characters, cut at a word. Unlike `slugify`, `&` is dropped
 * rather than read as "and", so links already shared keep their words.
 */
export function shareSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (slug.length <= SLUG_MAX) return slug
  const cut = slug.slice(0, SLUG_MAX)
  const lastBreak = cut.lastIndexOf('-')
  return lastBreak > 0 ? cut.slice(0, lastBreak) : cut
}

/**
 * The link's last segment: `<slug>-<short id>`, the bare short id when the
 * name slugs to nothing, or the id itself when it is not a UUID (a short id
 * of one would not read back to it).
 */
export function shareSegment(id: string, name?: string): string {
  if (!UUID.test(id)) return id
  const short = id.replace(/-/g, '').slice(0, SHORT_ID_LENGTH).toLowerCase()
  const slug = name ? shareSlug(name) : ''
  return slug ? `${slug}-${short}` : short
}

/** What a segment names: an exact id, or the UUID prefix of one. */
export type ParsedSegment =
  | { readonly kind: 'id'; readonly id: string }
  | { readonly kind: 'prefix'; readonly prefix: string }

/**
 * Read a segment. A full UUID is itself; one ending in {@link SHORT_ID_LENGTH}
 * hex digits names the id they begin, as the UUID-shaped prefix
 * `0a1b2c3d-4e5f` (look it up as a range); anything else is taken whole, as
 * an id that is not a UUID. A reader whose prefix finds nothing should try
 * the whole segment too, so such an id that happens to end in hex resolves
 * (or try the whole segment first, when such ids could collide with a prefix).
 */
export function parseShareSegment(segment: string): ParsedSegment {
  if (UUID.test(segment)) return { kind: 'id', id: segment }
  const tail = SHORT_TAIL.exec(segment)?.[1]
  if (tail === undefined) return { kind: 'id', id: segment }
  const hex = tail.toLowerCase()
  return { kind: 'prefix', prefix: `${hex.slice(0, 8)}-${hex.slice(8)}` }
}

/** Whether `id` is the one `segment` names. */
export function segmentNames(segment: string, id: string): boolean {
  const parsed = parseShareSegment(segment)
  if (parsed.kind === 'prefix') return id.toLowerCase().startsWith(parsed.prefix) || id === segment
  return UUID.test(id) ? parsed.id.toLowerCase() === id.toLowerCase() : parsed.id === id
}

/**
 * A shared thing's page: `sharePath('pilot', id, 'Rook Vance')` is
 * `/p/pilot/rook-vance-0a1b2c3d4e5f`. `base` defaults to `/p`; a trailing
 * slash on it is dropped.
 */
export function sharePath(kind: string, id: string, name?: string, base = '/p'): string {
  return `${base.replace(/\/+$/, '')}/${encodeURIComponent(kind)}/${encodeURIComponent(shareSegment(id, name))}`
}
