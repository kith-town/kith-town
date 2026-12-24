/**
 * Lists where a campaign differs between Kith and the game site it is linked on: its name, its
 * GM and who plays, and links only one side knows. For before a site is switched to copies
 * (src/campaign-copy.ts), whose first copy settles all of it Kith's way, and after, when there
 * should be nothing to list.
 *
 *   bun scripts/compare-sites.ts [salvageunion | duality-town]
 *
 * Reads the live databases and changes nothing. Needs `cf` signed in. Prints ids and campaign
 * names, never who somebody is: don't paste them anywhere public.
 */
import { execFileSync } from 'node:child_process'

const KITH = '6d2002e5-7c34-48ee-8177-7d29422160ce'

/** Whom a site has, by their Discord id, `account:<Kith's>`, or else the site's own id. */
const SITE_PERSON = `coalesce(a.discord_id,
  case when a.central_id like 'kith:%' then 'account:' || substr(a.central_id, 6) end`

const SITES = {
  salvageunion: {
    database: '10bc74c2-6953-42f3-875b-71dd62f54856',
    sql: `SELECT l.kith_campaign_id AS campaign, l.game_id AS there, g.name AS name,
        m.mediator AS gm, ${SITE_PERSON}, m.discord_id) AS person
      FROM kith_links l LEFT JOIN games g ON g.game_id = l.game_id
      LEFT JOIN memberships m ON m.game_id = l.game_id
      LEFT JOIN accounts a ON a.account_id = m.discord_id OR a.discord_id = m.discord_id
        OR (a.discord_id IS NULL AND m.discord_id LIKE 'account:%'
          AND a.central_id = 'kith:' || substr(m.discord_id, 9))`
  },
  'duality-town': {
    database: 'b6bfe2cb-33d9-41d1-af14-d43c92292a4c',
    sql: `SELECT t.kith_campaign_id AS campaign, t.id AS there, t.name AS name, s.gm AS gm,
        ${SITE_PERSON}, s.account_id) AS person
      FROM live_tables t
      JOIN (SELECT id AS table_id, owner_id AS account_id, 1 AS gm FROM live_tables
        UNION ALL SELECT table_id, account_id, 0 FROM table_seats) s ON s.table_id = t.id
      LEFT JOIN accounts a ON a.account_id = s.account_id
      WHERE t.kith_campaign_id IS NOT NULL`
  }
} as const
type Site = keyof typeof SITES

/** One campaign and one person on it, or on nobody's roster with `person` null. */
interface Row {
  campaign: string
  there?: string
  name: string | null
  gm: number | null
  person: string | null
  state?: string
}

function query<T>(database: string, sql: string): T[] {
  const out = execFileSync('bunx', ['cf', 'd1', 'query', database, '--quiet', '--sql', sql], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
  const answer = JSON.parse(out)
  const [first] = Array.isArray(answer) ? answer : answer.result
  return first.results
}

const ON_KITH = `SELECT c.id AS campaign, c.name AS name, c.state AS state, p.gm AS gm, p.person AS person
  FROM campaigns c LEFT JOIN (
    SELECT campaign_id, user_id AS person, role = 'gm' AS gm FROM campaign_members WHERE ghost = 0
    UNION SELECT s.target_id, s.user_id, 0 FROM signups s JOIN campaigns f ON f.id = s.target_id
      WHERE s.target_type = 'campaign_forming' AND s.state = 'in' AND f.state = 'FORMING'
  ) p ON p.campaign_id = c.id`

/** Every name Kith has for somebody, for the site’s to be found by. `discord_id` is Kith’s own id. */
const NAMES = `SELECT u.discord_id AS person, u.discord_user_id AS name FROM users u WHERE u.discord_user_id IS NOT NULL
  UNION SELECT u.discord_id, 'account:' || a.account_id FROM sign_in_accounts a
    JOIN users u ON u.discord_user_id = coalesce(a.discord_id, a.linked_discord_id) OR u.discord_id = a.account_id`

const asked = process.argv[2]
if (asked !== undefined && !(asked in SITES)) {
  console.error(`Usage: compare-sites.ts [${Object.keys(SITES).join(' | ')}]`)
  process.exit(1)
}

const byCampaign = (rows: Row[]) => {
  const grouped = new Map<string, Row[]>()
  for (const row of rows) grouped.set(row.campaign, [...(grouped.get(row.campaign) ?? []), row])
  return grouped
}
const kith = byCampaign(query<Row>(KITH, ON_KITH))
const names = new Map(
  query<{ person: string; name: string }>(KITH, NAMES).map(({ person, name }) => [name, person])
)
const known = query<{ site: string; there: string; campaign: string }>(
  KITH,
  `SELECT site, site_campaign_id AS there, campaign_id AS campaign FROM site_backports
   WHERE state = 'linked'`
)

for (const site of (asked === undefined ? Object.keys(SITES) : [asked]) as Site[]) {
  const linked = byCampaign(query<Row>(SITES[site].database, SITES[site].sql))
  const lines: string[] = []
  for (const [campaign, there] of linked) {
    const here = kith.get(campaign)
    const say = (what: string) => lines.push(`${campaign} (${there[0]?.there}): ${what}`)
    if (!here) {
      say('not on Kith')
      continue
    }
    if (there[0]?.name !== here[0]?.name)
      say(`called “${there[0]?.name}” there and “${here[0]?.name}” on Kith`)
    const people = (rows: Row[], wanted?: number) =>
      new Set(
        rows
          .filter(({ gm, person }) => person !== null && (wanted === undefined || gm === wanted))
          .map(({ person }) => names.get(person as string) ?? (person as string))
      )
    const onSite = people(there)
    const onKith = people(here)
    for (const gm of people(there, 1))
      if (!people(here, 1).has(gm)) say(`its GM there, ${gm}, does not run it on Kith`)
    for (const one of onSite) if (!onKith.has(one)) say(`${one} is on it there only`)
    for (const one of onKith) if (!onSite.has(one)) say(`${one} is on it on Kith only`)
  }
  for (const one of known)
    if (one.site === site && !linked.has(one.campaign))
      lines.push(`${one.campaign} (${one.there}): linked on Kith only`)
  console.info(`${site}: ${linked.size} linked, ${lines.length} differences`)
  for (const line of lines) console.info(`  ${line}`)
}
