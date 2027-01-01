import { GAME } from 'game-reference/game'

/** This site's own address, as the build is for it: staging's is set by tools/workers-builds.ts. */
export const SITE_ORIGIN: string = import.meta.env.PUBLIC_SITE_ORIGIN || GAME.site
