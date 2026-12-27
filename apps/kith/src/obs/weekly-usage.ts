import type { Env } from '../env.ts'
import { SITE_IDS, SITES, type Site } from '../sites/index.ts'
import { tellKithOnce } from './tell-admin.ts'

/** What the night's copy wrote down of each database (`scripts/usage-totals.ts` at the repo root). */
interface Totals {
  orrey: {
    cameBack: number
    campaigns: number
    played: number
    playedSalvageUnion: number
    playedDualityTown: number
  }
  'su-shared': GameSite
  'dh-shared': GameSite
}
interface GameSite {
  characters: number
  cameBack: number
  campaigns: number
}

/** Where each site's numbers are in {@link Totals}. */
const COUNTED: Readonly<
  Record<
    Site,
    {
      database: Exclude<keyof Totals, 'orrey'>
      played: 'playedSalvageUnion' | 'playedDualityTown'
    }
  >
> = {
  salvageunion: { database: 'su-shared', played: 'playedSalvageUnion' },
  'duality-town': { database: 'dh-shared', played: 'playedDualityTown' }
}

const WEEK = 7 * 86_400_000
/** From this hour, UTC, a night with no numbers is said to have none: until then it may be run again. */
const GIVE_UP_HOUR = 20

/** Posts how much the three sites were used, beside the week before. Totals only. */
export async function postWeeklyUsage(env: Env, now: Date): Promise<void> {
  if (!env.DB_COPIES) return
  const day = now.toISOString().slice(0, 10)
  const totals = await totalsOf(env.DB_COPIES, day)
  if (!totals && now.getUTCHours() < GIVE_UP_HOUR) return
  const before = await totalsOf(
    env.DB_COPIES,
    new Date(now.getTime() - WEEK).toISOString().slice(0, 10)
  )
  await tellKithOnce(env, {
    targetId: 'usage',
    // Apart, so numbers counted after it was said are still posted.
    label: `weekly-usage${totals ? '' : '-missing'}:${day}`,
    payload: {
      content: totals
        ? weeklyUsage(now, totals, before)
        : 'This week’s usage numbers weren’t counted. See why: https://github.com/kith-town/kith-town/actions/workflows/copy-databases.yml',
      components: [],
      allowed_mentions: { parse: [], roles: [] }
    }
  })
}

async function totalsOf(copies: R2Bucket, day: string): Promise<Totals | null> {
  const { objects } = await copies.list({ prefix: day })
  const newest = objects
    .map(object => object.key)
    .filter(key => key.endsWith('/usage.json'))
    .sort()
    .at(-1)
  const file = newest ? await copies.get(newest) : null
  return file ? file.json<Totals>() : null
}

export function weeklyUsage(now: Date, totals: Totals, before: Totals | null): string {
  const date = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })
  const game = (name: string, key: 'su-shared' | 'dh-shared', played: number) =>
    site(name, [
      `Characters finished: ${counted(totals[key].characters, before?.[key].characters)}`,
      ...people(totals[key], before?.[key]),
      `Sessions played: ${played}`
    ])
  return [
    `**Weekly usage numbers, to ${date.format(now)}**`,
    ...SITE_IDS.map(id => {
      const { database, played } = COUNTED[id]
      return game(SITES[id].name, database, totals.orrey[played])
    }),
    site('Kith.town, with the game sites’ campaigns', [
      ...people(totals.orrey, before?.orrey),
      `Sessions played: ${totals.orrey.played}`
    ]),
    '-# Came back: here in the last 30 days, a week or more after joining.'
  ].join('\n')
}

const site = (name: string, lines: string[]): string =>
  [`**${name}**`, ...lines.map(line => `- ${line}`)].join('\n')

const people = (
  now: Pick<GameSite, 'cameBack' | 'campaigns'>,
  before: Pick<GameSite, 'cameBack' | 'campaigns'> | undefined
): string[] => [
  `People who came back: ${counted(now.cameBack, before?.cameBack)}`,
  `Campaigns with two or more people: ${counted(now.campaigns, before?.campaigns)}`
]

/** A total, with how it moved in the week when it did. */
function counted(now: number, before: number | undefined): string {
  const moved = before === undefined ? 0 : now - before
  if (moved === 0) return String(now)
  return `${now} (${moved > 0 ? '+' : '−'}${Math.abs(moved)})`
}
