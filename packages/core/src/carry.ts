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

/**
 * The link that opens a character in Vellum: `<app>?c=<plain code>`. Vellum
 * reads it in the browser and keeps it in localStorage; nothing reaches a
 * server. `character` is what Vellum's own schema says, which the site writes; `app` defaults to
 * {@link VELLUM_APP_URL}.
 */
export function vellumUrl(character: object, app: string = VELLUM_APP_URL): string {
  const url = new URL(app)
  url.searchParams.set('c', encodeLinkCode(character))
  return url.toString()
}
