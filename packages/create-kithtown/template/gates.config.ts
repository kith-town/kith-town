/**
 * The one gate registry, read by `bun run check` (profile `full`), pre-push
 * (`--fast`) and CI, through the Kith Framework's runner (`kithtown/gates`).
 * Add a gate here, never in lefthook.yml or a workflow. `build` runs first,
 * alone: its refusals (dead links, page heads, the 404 page) are gates too.
 */
import { bundleSize, defineGates } from 'kithtown/gates'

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
    // The build's JavaScript, from dist/: raise a budget on purpose, never to get green.
    bundleSize({ maxLargest: 150 * 1024, maxBytes: 400 * 1024, profiles: FULL }),
    {
      id: 'biome',
      guards: 'format and lint (Biome)',
      fix: 'bun run format, then fix what lint reports',
      cmd: ['bunx', 'biome', 'check', '.'],
      profiles: ALL
    },
    {
      id: 'typecheck',
      guards: 'TypeScript across the site, tools and tests',
      fix: 'fix the type errors printed',
      cmd: ['bun', 'run', 'typecheck'],
      profiles: ALL
    },
    {
      id: 'no-rules-text',
      guards: 'no rules text is tracked: only SRD content the licence allows belongs here',
      fix: 'rules text belongs in the private rules repo: git rm --cached it',
      cmd: ['bunx', 'kithtown', 'gates', 'hygiene', '--only=no-rules-text'],
      profiles: ALL
    },
    {
      id: 'test',
      guards:
        'the site keeps the family layout: Reference, Build, Campaigns, the page shell and footer',
      fix: 'fix the failing test',
      cmd: ['bun', 'run', 'test'],
      profiles: ALL
    }
  ]
})
