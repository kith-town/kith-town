/**
 * The one gate registry, read by `bun run check` (profile `full`), its `--fast`
 * profile and CI, through the kit's own runner (`packages/gates`). Add a gate
 * here, never in a workflow.
 *
 * The runner and `defineGates` are read from `packages/gates/src`: this repo
 * builds the kit, so the published `kithtown gates` bin is not there before
 * `build` runs. `build` runs first, alone, because every later gate reads the
 * packages' `dist/`; if it fails, the rest are skipped. `bun run check` runs
 * the rest one at a time (`--jobs=1`), as the old `&&` chain did.
 */
import { FILE_SIZE_DEFAULTS, fileSize } from './packages/gates/src/file-size'
import { defineGates } from './packages/gates/src/registry'

const FULL = ['full'] as const
const ALL = ['full', 'fast'] as const

export default defineGates({
  profiles: ['full', 'fast'],
  checks: [
    {
      id: 'build',
      guards: 'every @kithtown/* package and kithtown build (bunup: ESM + .d.ts)',
      fix: 'read the bunup error; after changing exports, bun --filter kithtown exports',
      cmd: ['bun', 'run', 'build'],
      first: true,
      profiles: FULL
    },
    {
      id: 'biome',
      guards: 'format and lint (biome ci)',
      fix: 'bun run format, then fix what lint reports',
      cmd: ['bunx', 'biome', 'ci', '.'],
      profiles: ALL
    },
    {
      id: 'typecheck',
      guards: 'TypeScript across the packages, dev.kith.town and scripts/',
      fix: 'fix the type errors printed',
      cmd: ['bun', 'run', 'typecheck'],
      profiles: FULL
    },
    {
      id: 'test',
      guards: 'every package’s tests (bun:test)',
      fix: 'fix the failing test (bun --filter <package> test to run one package)',
      cmd: ['bun', 'run', 'test'],
      profiles: FULL
    },
    {
      id: 'plugin',
      guards: 'the kithtown Claude Code plugin (plugins/kithtown)',
      fix: 'fix what scripts/plugin.test.ts reports; every plugin change bumps plugin.json',
      cmd: ['bun', 'run', 'test:plugin'],
      profiles: ALL
    },
    {
      id: 'site',
      guards: 'dev.kith.town builds',
      fix: 'read the Astro error (bun run site:dev to look)',
      cmd: ['bun', 'run', 'site:build'],
      profiles: FULL
    },
    {
      id: 'publish',
      guards: 'every package packs into a tarball that would publish',
      fix: 'read what scripts/publish.ts --dry-run refuses',
      cmd: ['bun', 'scripts/publish.ts', '--dry-run'],
      profiles: FULL
    },
    {
      id: 'kith',
      guards: 'Kith (apps/kith): typecheck, API contract and tests, on the built kit',
      fix: 'fix what bun run kith:check prints',
      cmd: ['bun', 'run', 'kith:check'],
      profiles: FULL
    },
    fileSize({
      // Files over 600 lines when the kit took on its own gate, each held at that size: lower an
      // entry when its file shrinks, delete it once within 600. Never raise one, never add one.
      overBudget: {
        'apps/kith/src/api/v1/schemas.ts': 949,
        'apps/kith/src/attendance/render.ts': 729,
        'apps/kith/src/db/schema.ts': 1570,
        'apps/kith/src/discord/interactions.ts': 1127,
        'apps/kith/src/http/app.ts': 891,
        'apps/kith/src/hub/server-door.ts': 911,
        'apps/kith/web/src/api.ts': 1654,
        'apps/kith/web/src/pages/Account.tsx': 658,
        'apps/kith/web/src/pages/GameHome.tsx': 638,
        'packages/astro/src/index.ts': 753,
        'packages/astro/src/sw.ts': 714,
        'packages/core/src/search.ts': 1101,
        'packages/ui/src/dialog.ts': 719,
        'packages/ui/src/kith/campaign-card.ts': 1020,
        'packages/ui/src/kith/sign-in.ts': 614,
        'packages/ui/src/live.ts': 796,
        'packages/worker/src/auth/store.ts': 821
      },
      // Kith's API client is generated from its OpenAPI document.
      skipFile: new RegExp(`${FILE_SIZE_DEFAULTS.skipFile.source}|\\.generated\\.ts$`),
      // ~80% of the 626 files scanned when the gate landed: a catastrophe floor.
      floor: 500,
      profiles: ALL
    }),
    {
      id: 'kith-e2e',
      guards: "Kith's public pages in Chromium: WCAG 2.2 AA (axe) and No needless scrolling",
      fix: 'read the failing spec in apps/kith/e2e (bun run --filter kith shot / to look)',
      cmd: ['bun', 'run', 'kith:e2e'],
      profiles: FULL
    },
    {
      id: 'ui-e2e',
      guards: 'every kit element in Chromium, in each theme by day and by night: WCAG 2.2 AA (axe)',
      fix: 'read the failing spec in packages/ui/e2e; a new element needs a specimen in e2e/specimens',
      cmd: ['bun', 'run', 'ui:e2e'],
      profiles: FULL
    }
  ]
})
