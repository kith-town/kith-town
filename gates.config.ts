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
import { docDrift } from './packages/gates/src/doc-drift'
import { FILE_SIZE_DEFAULTS, fileSize } from './packages/gates/src/file-size'
import { migrations } from './packages/gates/src/migrations'
import { type CheckSpec, defineGates } from './packages/gates/src/registry'
import { styleScale } from './packages/gates/src/style-scale'
import { textFloor } from './packages/gates/src/text-floor'

const FULL = ['full'] as const
const ALL = ['full', 'fast'] as const

const CHECKS: readonly CheckSpec[] = [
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
    id: 'starter',
    guards: 'a new site, as bun create kithtown writes it, installs and passes its own gates',
    fix: 'bun scripts/starter.ts --keep <dir> leaves the sites there to look at; fix the template',
    cmd: ['bun', 'scripts/starter.ts'],
    profiles: FULL
  },
  {
    id: 'kith',
    guards: 'Kith (apps/kith): typecheck, API contract and tests, on the built kit',
    fix: 'fix what bun run kith:check prints',
    cmd: ['bun', 'run', 'kith:check'],
    profiles: FULL
  },
  docDrift({
    registry: () => CHECKS,
    // Every session loads these through CLAUDE.md. Never raise a number: cut the file instead.
    size: { claudeMd: 6_000, guides: ['plugins'], overBudget: { 'apps/kith/CLAUDE.md': 9_800 } },
    profiles: ALL
  }),
  migrations({ dir: 'apps/kith/drizzle', profiles: ALL }),
  fileSize({
    // Files over 600 lines when the kit took on its own gate, each held at that size: lower an
    // entry when its file shrinks, delete it once within 600. Never raise one, never add one.
    overBudget: {
      'apps/kith/src/db/schema.ts': 927,
      'apps/kith/src/discord/interactions.ts': 936,
      'apps/kith/src/http/app.ts': 700,
      'packages/astro/src/index.ts': 729,
      'packages/astro/src/sw.ts': 711,
      'packages/core/src/search.ts': 1101,
      'packages/ui/src/dialog.ts': 623,
      'packages/worker/src/auth/store.ts': 810
    },
    // Kith's API client is generated from its OpenAPI document.
    skipFile: new RegExp(`${FILE_SIZE_DEFAULTS.skipFile.source}|\\.generated\\.ts$`),
    // ~80% of the 626 files scanned when the gate landed: a catastrophe floor.
    floor: 500,
    profiles: ALL
  }),
  textFloor({ floor: 500, profiles: ALL }),
  styleScale({
    id: 'kith-scale',
    guards: "Kith's pages use its six text sizes, its spacing scale and its corners",
    fix: 'use the nearest step in apps/kith/web/src/styles.css',
    text: {
      tokens: ['meta', 'ui', 'title', 'date', 'page', 'display'].map(name => `--text-${name}`),
      // Under 16px, an iPhone zooms the page in on a field.
      values: ['max(16px, var(--text-ui))'],
      except: [
        { selector: /^\.(show-slide|poster)-words h1$/, why: 'a headline over art' },
        { selector: '.front-words h1', why: 'the front page’s headline' }
      ]
    },
    spacing: {
      // The scale, and the hairlines under it that line a mark up with its text.
      values: [1, 2, 3, 4, 8, 12, 16, 24, 32, 48].map(step => `${step}px`),
      // Measured off something else on the page, not chosen: what each clears or lines up with.
      except: [
        { selector: '.account-menu', why: 'its button’s own inset' },
        { selector: '.empty', why: 'the picture beside the words' },
        { selector: '.halves-back', why: 'a tall target in a short line' },
        { selector: 'select:not([part], [multiple], [size])', why: 'the arrow' },
        { selector: '.check + .hint', why: 'the box above it' },
        { selector: '.front-words', why: 'centered on the screen' },
        { selector: '.privacy-words :is(ul, ol)', why: 'room for the list’s marks' },
        {
          selector: 'body:has(st-stop-sign) .halves:not(.whole) .halves-side',
          why: 'the stop sign'
        },
        { selector: /^\.show-slide/, why: 'words over a picture clear its caption and buttons' }
      ]
    },
    corners: {
      tokens: ['--radius', '--radius-lg'],
      values: ['50%', '99px', '3px', '4px']
    },
    source: /^apps\/kith\/web\/src\/(styles\.css|.*\.tsx)$/,
    floor: 80,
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

export default defineGates({ profiles: ['full', 'fast'], checks: CHECKS })
