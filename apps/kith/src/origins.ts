/**
 * Where this build of Kith and its game sites live: kith.town and the live
 * sites, or staging's, which talk only to each other. The build says which, as
 * `KITH_ORIGIN` (the staging `define` in wrangler.config.ts for the Worker,
 * web/vite.config.ts for the site), read by the kit's `KITH_SITE`. No Worker
 * imports: the web app shares it.
 */
import { KITH_SITE } from '@kithtown/core/kith'

export const STAGING_ORIGIN = 'https://staging.kith.town'

/** Kith itself, as people reach it. */
export const ORIGIN: string = KITH_SITE

export const STAGING: boolean = ORIGIN === STAGING_ORIGIN

/** Each game site, by the name Kith knows it by (`SITES`). */
export const SITE_ORIGINS = STAGING
  ? ({
      salvageunion: 'https://staging.salvageunion.io',
      'duality-town': 'https://staging.duality.town'
    } as const)
  : ({ salvageunion: 'https://salvageunion.io', 'duality-town': 'https://duality.town' } as const)
