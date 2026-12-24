/**
 * Things carried whole in a link: a character in Vellum's `?c=`. The value is
 * JSON, UTF-8 encoded and written as base64url (no `=` padding), so it never
 * needs a server. {@link encodeLinkCode} and {@link decodeLinkCode} are
 * synchronous, so an app can read a link before its first render.
 *
 * Imports nothing, so a Discord bot or a browser bundle can read it.
 */

function toBase64Url(bytes: Uint8Array): string {
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)))
  }
  return btoa(chunks.join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The bytes a code carries, or undefined when it is not base64url. */
function fromBase64Url(code: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(code) || code.length % 4 === 1) return undefined
  const base64 = code.replace(/-/g, '+').replace(/_/g, '/')
  try {
    const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    return Uint8Array.from(binary, char => char.charCodeAt(0))
  } catch {
    return undefined
  }
}

/** The JSON value `bytes` spell, or undefined when they are not UTF-8 JSON. */
function readJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return undefined
  }
}

/** A JSON value as a plain link code: `{"a":1}` is `eyJhIjoxfQ`. */
export function encodeLinkCode(value: unknown): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(value)))
}

/**
 * Read a plain link code back. Undefined when it is not one: bad base64url,
 * bytes that are not UTF-8, or text that is not JSON. Check the shape of what
 * comes back before trusting it; anyone can write a link.
 */
export function decodeLinkCode(code: string): unknown {
  const bytes = fromBase64Url(code)
  return bytes ? readJson(bytes) : undefined
}

/** Where Vellum, the stream HUD, opens a character: its app's address. */
export const VELLUM_APP_URL = 'https://vellumhud.com/app/'

/** The schema version of {@link StreamCharacter}: Vellum's character v1. */
export const STREAM_CHARACTER_VERSION = 1

/** The most Hope a Daggerheart character holds (SRD), and so the most Vellum draws. */
export const STREAM_MAX_HOPE = 6

/** The conditions every Daggerheart character can have (SRD: Hidden, Restrained, Vulnerable). */
export const STREAM_CONDITIONS = ['hidden', 'restrained', 'vulnerable'] as const
export type StreamCondition = (typeof STREAM_CONDITIONS)[number]

/**
 * A character as Vellum reads it from `?c=`: its version 1 schema. Vellum owns
 * the schema and migrates old versions; this is the shape a site writes.
 * Tracks are the indices of their marked slots: HP 2 of 6 is `hp: [0, 1]`
 * with `slotCounts.hp: 6`.
 */
export type StreamCharacter = {
  readonly version: typeof STREAM_CHARACTER_VERSION
  readonly system: 'daggerheart'
  readonly identity: {
    readonly name: string
    readonly class: string
    readonly ancestry: string
    readonly subclass?: string
    readonly community?: string
    readonly level?: number
  }
  readonly stats: {
    readonly hope: number
    readonly hp: readonly number[]
    readonly stress: readonly number[]
    readonly armorSlots: readonly number[]
  }
  readonly slotCounts: { readonly hp: number; readonly stress: number; readonly armorSlots: number }
  readonly thresholds?: { readonly major: number; readonly severe: number }
  readonly conditions: {
    readonly core: Readonly<Record<StreamCondition, boolean>>
    readonly feature: Readonly<Record<string, boolean>>
  }
  readonly featureConditions: readonly string[]
}

/** A track as a sheet holds it: how many slots, how many marked. */
export type StreamTrack = { readonly marked: number; readonly slots: number }

/** What a sheet knows, in the words a sheet uses, for {@link streamCharacter}. */
export type StreamCharacterInput = {
  readonly name: string
  readonly class: string
  readonly ancestry: string
  readonly subclass?: string | undefined
  readonly community?: string | undefined
  readonly level?: number | undefined
  readonly hope: number
  readonly hp: StreamTrack
  readonly stress: StreamTrack
  readonly armor: StreamTrack
  readonly thresholds?: { readonly major: number; readonly severe: number } | undefined
  /** Conditions the character has now, by name, any case: `Vulnerable`. Others are ignored. */
  readonly conditions?: readonly string[] | undefined
}

/** A whole number from 0 to `max`; 0 when it is not a number. */
function count(value: number, max: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(Math.round(value), max)) : 0
}

/** The first `marked` slots of a track, filled from the left as Vellum fills them. */
function marks(track: StreamTrack): { slots: number; marked: number[] } {
  const slots = count(track.slots, 99)
  return { slots, marked: Array.from({ length: count(track.marked, slots) }, (_, i) => i) }
}

/**
 * A sheet's character as Vellum's {@link StreamCharacter}. Vellum needs a
 * name, class and ancestry: an empty one is sent as `Unknown` so the link
 * still opens.
 */
export function streamCharacter(input: StreamCharacterInput): StreamCharacter {
  const named = (text: string) => text.trim() || 'Unknown'
  const hp = marks(input.hp)
  const stress = marks(input.stress)
  const armor = marks(input.armor)
  const has = new Set((input.conditions ?? []).map(c => c.trim().toLowerCase()))
  const core = Object.fromEntries(STREAM_CONDITIONS.map(id => [id, has.has(id)])) as Record<
    StreamCondition,
    boolean
  >
  const optional = (text: string | undefined) => (text?.trim() ? text.trim() : undefined)
  const subclass = optional(input.subclass)
  const community = optional(input.community)
  return {
    version: STREAM_CHARACTER_VERSION,
    system: 'daggerheart',
    identity: {
      name: named(input.name),
      class: named(input.class),
      ancestry: named(input.ancestry),
      ...(subclass ? { subclass } : {}),
      ...(community ? { community } : {}),
      ...(input.level !== undefined ? { level: count(input.level, 10) } : {})
    },
    stats: {
      hope: count(input.hope, STREAM_MAX_HOPE),
      hp: hp.marked,
      stress: stress.marked,
      armorSlots: armor.marked
    },
    slotCounts: { hp: hp.slots, stress: stress.slots, armorSlots: armor.slots },
    ...(input.thresholds
      ? {
          thresholds: {
            major: count(input.thresholds.major, 999),
            severe: count(input.thresholds.severe, 999)
          }
        }
      : {}),
    conditions: { core, feature: {} },
    featureConditions: []
  }
}

/**
 * The link that opens a character in Vellum: `<app>?c=<plain code>`. Vellum
 * reads it in the browser and keeps it in localStorage; nothing reaches a
 * server. `app` defaults to {@link VELLUM_APP_URL}.
 */
export function vellumUrl(character: StreamCharacter, app: string = VELLUM_APP_URL): string {
  const url = new URL(app)
  url.searchParams.set('c', encodeLinkCode(character))
  return url.toString()
}
