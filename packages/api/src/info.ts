/**
 * `GET /api/info.json`: what a product says about itself to the rest of the
 * family. Kith, Vellum and jrvs.works read it publicly, so it is CORS-open
 * and holds nothing private. `kithtown.compat` is the contract version: it
 * moves only when a shared shape changes (additive is minor, a removed or
 * retyped field is major), so either side can refuse a mismatch instead of
 * failing silently.
 */

import type { GameConfig } from '@kithtown/core'

/** Where every product serves it. */
export const INFO_PATH = '/api/info.json'

/**
 * The contract version this release of Kith.town speaks: the shapes of
 * `/api/info.json`, `Source`, `Identity` and the table and character
 * contracts. Bump the minor for an addition, the major for a removal.
 */
export const COMPAT_VERSION = '1.0'

export interface ApiInfo {
  /** The product's canonical origin: `https://site.example`. */
  site: string
  /** The product's name. */
  name: string
  /** The game it serves, when it is an SRD site. */
  game?: { id: string; name: string } | undefined
  /** Its dataset API, when it has one. */
  api?: { version: number; path: string } | undefined
  /** SRD editions served, oldest first. */
  editions?: string[] | undefined
  /** The deployed commit, when known. */
  release?: string | undefined
  /** Whether the product is up: `ok`, or `degraded`. */
  status: 'ok' | 'degraded'
  kithtown: { compat: string }
}

export interface ApiInfoInput {
  site: string
  name: string
  game?: GameConfig | undefined
  api?: { version: number; path: string } | undefined
  release?: string | undefined
  status?: ApiInfo['status'] | undefined
}

/** The info a product serves, from its game config where it has one. */
export function apiInfo(input: ApiInfoInput): ApiInfo {
  const info: ApiInfo = {
    site: input.site.replace(/\/$/, ''),
    name: input.name,
    status: input.status ?? 'ok',
    kithtown: { compat: COMPAT_VERSION }
  }
  if (input.game) {
    info.game = { id: input.game.id, name: input.game.name }
    info.editions = input.game.editions.map(edition => edition.version)
  }
  if (input.api) info.api = input.api
  if (input.release) info.release = input.release
  return info
}
