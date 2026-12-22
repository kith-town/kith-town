/** Set by a build (`define` in Vite or wrangler) that talks to another Kith.town: a staging site. */
declare const KITH_ORIGIN: string | undefined

/**
 * Kith.town as this build reaches it, by the same rule as `KITH_SITE` in
 * `@kithtown/core/kith`: written again here because this package depends on nothing.
 */
export const KITH_SITE: string =
  (typeof KITH_ORIGIN === 'string' && KITH_ORIGIN) ||
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.KITH_ORIGIN ||
  'https://kith.town'
