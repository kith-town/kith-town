/**
 * What a door other than kith.town's own may ask `/v1` for. The gateway
 * (`src/gateway/`) takes a person on a sister site's word, so it carries
 * only the writes a player makes with a button, their own answers and nothing
 * that runs a table, and only what a player reads. Running a table or a circle
 * stays on kith.town behind Kith's own sign-in. One exception, outside
 * this list: the gateway's `POST /v1/site-campaigns` (`src/sites/campaigns.ts`),
 * the Kith side of a campaign a GM just made on that site. It makes a table
 * only in that GM's own "My campaigns" circle, and the site is a first-party
 * Worker bound by service binding, trusted as it already is for who is asking.
 */
const PLAYER_WRITES: ReadonlyArray<readonly [string, RegExp]> = [
  ['PUT', /^\/sessions\/[^/]+\/rsvp$/],
  ['PUT', /^\/polls\/[^/]+\/response$/],
  ['PUT', /^\/campaigns\/[^/]+\/signup$/],
  ['PUT', /^\/homes\/[^/]+\/character$/],
  ['POST', /^\/homes\/[^/]+\/stop(\/lift)?$/],
  ['POST', /^\/homes\/[^/]+\/suggestions$/],
  ['PUT', /^\/surveys\/[^/]+\/answers$/]
]

/** Routes no other door reads either, and why: how you sign in to Kith, and everything it holds about you. */
const SITE_ONLY_READS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\/circles\/[^/]+\/connect$/, 'A server is connected on kith.town.'],
  [
    /^\/circles\/[^/]+\/server(\/|$)/,
    'A server’s channels, roles and people are picked on kith.town.'
  ],
  [
    /^\/homes\/[^/]+\/lines$/,
    'A campaign’s lines and veils are read on kith.town and its game’s own site.'
  ],
  [
    /^\/homes\/[^/]+\/wiki(\/|$)/,
    'A campaign’s wiki is read on kith.town and its game’s own site.'
  ],
  [/^\/me\/data$/, 'Download your data on kith.town.'],
  [
    /^\/(me|campaigns\/[^/]+)\/availability$/,
    'When people can play is said, and read by their GMs, on kith.town.'
  ],
  [/^\/me\/blocks$/, 'Who you blocked is read on kith.town.'],
  [/^\/me\/email-reminders$/, 'Email reminders are set on kith.town.'],
  [/^\/me\/devices$/, 'Notifications on your devices are set on kith.town.'],
  [/^\/me\/hearing$/, 'How you hear about sessions is set on kith.town and its game’s own site.'],
  [/^\/me\/waiting$/, 'What waits on you is read on kith.town and its game sites.'],
  [/^\/campaigns\/[^/]+\/again$/, 'A GM plays again with their group from kith.town.'],
  [/^\/campaigns\/[^/]+\/invite$/, 'A campaign’s invite link is read and replaced on kith.town.']
]

/**
 * What a game site's gateway carries beside those: what waits on its reader, for the count in its
 * header; and for a campaign's page there, how its reader
 * wants to hear about sessions, its lines and veils, and its wiki. Whatever somebody in the campaign may
 * do there on kith.town, and what its GM alone may: the routes decide who that is, as on kith.town.
 */
const SITE_TABS: ReadonlyArray<readonly [string, RegExp]> = [
  ['GET', /^\/me\/waiting$/],
  ['GET', /^\/me\/hearing$/],
  ['PUT', /^\/me\/hearing$/],
  ['GET', /^\/homes\/[^/]+\/lines$/],
  ['POST', /^\/homes\/[^/]+\/lines$/],
  ['PUT', /^\/homes\/[^/]+\/lines\/[^/]+$/],
  ['DELETE', /^\/homes\/[^/]+\/lines\/[^/]+$/],
  ['GET', /^\/homes\/[^/]+\/wiki$/],
  ['POST', /^\/homes\/[^/]+\/wiki$/],
  ['GET', /^\/homes\/[^/]+\/wiki\/[^/]+$/],
  ['PUT', /^\/homes\/[^/]+\/wiki\/[^/]+$/],
  ['DELETE', /^\/homes\/[^/]+\/wiki\/[^/]+$/],
  ['PUT', /^\/homes\/[^/]+\/wiki\/[^/]+\/hidden$/],
  ['GET', /^\/homes\/[^/]+\/wiki\/[^/]+\/history(\/[^/]+)?$/],
  ['POST', /^\/homes\/[^/]+\/wiki\/[^/]+\/history\/[^/]+$/],
  ['POST', /^\/homes\/[^/]+\/wiki-pictures$/]
]

export function siteTabsAllow(method: string, path: string): boolean {
  return SITE_TABS.some(([m, pattern]) => m === method && pattern.test(path))
}

/** Why another door won't carry this request, or nothing when it will. `path` is under `/v1`. */
export function otherDoorRefusal(method: string, raw: string): string | undefined {
  // Read as Hono routes it: it decodes the path first, so `/me/%64ata` is `/me/data`.
  let path: string
  try {
    path = decodeURI(raw)
  } catch {
    return 'Not a path Kith.town reads.'
  }
  const siteOnly = SITE_ONLY_READS.find(([pattern]) => pattern.test(path))
  if (siteOnly) return siteOnly[1]
  if (method === 'GET' || method === 'HEAD') return undefined
  if (PLAYER_WRITES.some(([m, pattern]) => m === method && pattern.test(path))) return undefined
  return 'This door takes a player’s own answers only. Run a campaign on kith.town.'
}
