/**
 * The one gate registry, read by `bun run check` (profile `full`), pre-push
 * (`--fast`) and CI, through the Kith Framework's runner (`kithtown/gates`).
 * Add a gate here, never in lefthook.yml or a workflow. `build` runs first,
 * alone: its refusals (dead links, page heads, the 404 page) are gates too.
 */
import { bundleSize, defineGates, migrations, observability, workers } from 'kithtown/gates'

const FULL = ['full'] as const
const ALL = ['full', 'fast'] as const

export default defineGates({
  profiles: ['full', 'fast'],
  checks: [
    {
      id: 'build',
      guards: 'the site builds, with no dead link, missing page head or missing 404 page',
      fix: 'read the Astro error or the refusal it prints',
      cmd: ['bun', 'run', 'build'],
      first: true,
      profiles: FULL
    },
    // The build's JavaScript, from what a deploy ships: raise a budget on purpose, never to get green.
    bundleSize({
      dir: 'apps/web/.cloudflare/output/v1/workers/default/assets/_astro',
      maxLargest: 150 * 1024,
      maxBytes: 400 * 1024,
      profiles: FULL
    }),
    {
      id: 'biome',
      guards: 'format and lint (Biome)',
      fix: 'bun run format, then fix what lint reports',
      cmd: ['bunx', 'biome', 'check', '.'],
      profiles: ALL
    },
    {
      id: 'typecheck',
      guards: 'TypeScript across the site, the bot, the reference and tools',
      fix: 'fix the type errors printed',
      cmd: ['bun', 'run', 'typecheck'],
      profiles: ALL
    },
    {
      id: 'reference',
      guards: 'every entry parses, slugs are unique and every citation is a real page',
      fix: 'fix the data file it names (packages/reference/data)',
      cmd: ['bun', 'run', 'validate'],
      profiles: ALL
    },
    // The site and the bot keep one shape; a new Worker joins this list.
    workers({ workers: ['apps/discord-bot', 'apps/web'], profiles: ALL }),
    // A migration on main is never edited: the next change is a new file.
    migrations({ dir: 'apps/web/migrations', profiles: ALL }),
    observability({
      module: 'apps/web/src/lib/observability.ts',
      entries: ['apps/web/src/layouts/Base.astro'],
      worker: 'apps/web/src/worker/index.ts',
      routesReportPath: true,
      profiles: ALL
    }),
    {
      id: 'no-rules-text',
      guards: 'no rules text is tracked: only SRD content the licence allows belongs here',
      fix: 'rules text belongs in the private rules repo: git rm --cached it',
      cmd: ['bunx', 'kithtown', 'gates', 'hygiene', '--only=no-rules-text'],
      profiles: ALL
    },
    {
      id: 'test',
      guards: 'the site keeps the family layout, and its Worker, the bot and the reference work',
      fix: 'fix the failing test',
      cmd: ['bun', 'run', 'test'],
      profiles: ALL
    }
  ]
})
