import { settlePlace } from '../campaigns/place.ts'
import { LET_GO_JOB, letGoAgain } from '../site-gone.ts'
import { SITE_SEAT_JOB, askSiteAgain } from '../site-seats.ts'
import { SIGN_OUT_JOB, signOutAgain } from '../site-sign-out.ts'
import { PLACE_JOB } from './place.ts'

/** The jobs that ask the game sites, each with a payload it reads itself. */
export const ASKS_SITES = new Map([[PLACE_JOB, settlePlace]])
  .set(SITE_SEAT_JOB, askSiteAgain)
  .set(LET_GO_JOB, letGoAgain)
  .set(SIGN_OUT_JOB, signOutAgain)
