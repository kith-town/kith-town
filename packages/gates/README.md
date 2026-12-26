# kithtown/gates

One list of every check an SRD site runs. `bun run check`, pre-push and CI all read the same registry with a different profile, so no path skips a gate. Checks run in parallel and end in a pass/fail table; a failure prints the registry's fix above the check's own output.

```ts
// gates.config.ts under Bun; gates.config.mjs where Node runs it (Node before 22.18 can't read .ts)
import { defineGates } from 'kithtown/gates'

export default defineGates({
  profiles: ['full', 'fast', 'ci'],
  areas: ['code', 'docs'],
  checks: [
    {
      id: 'typecheck',
      guards: 'TypeScript across every workspace',
      fix: 'fix the type error',
      cmd: ['bun', 'run', 'typecheck'],
      areas: ['code'],
      profiles: ['full', 'fast', 'ci']
    }
  ]
})
```

```bash
kithtown-gates                       # the first profile
kithtown-gates --fast                # or --profile=<name>
kithtown-gates typecheck biome       # just these, whatever the profile
kithtown-gates --areas=docs --skip=audit --jobs=4
kithtown-gates --list
kithtown-gates hygiene               # the kit's own gates, below
```

## One format (`kithtown/gates/biome`)

How every Kith Framework repo's code is laid out, as a Biome config to extend: 2 spaces, 100 columns, single quotes (in CSS too), no semicolons, no trailing commas, bare arrow parameters. A site adds its own lint rules and never sets a formatter option of its own, so code moves between the kit and the sites with no reformatting.

```jsonc
// biome.jsonc
{ "extends": ["jrvs-works-ci/biome", "kithtown/gates/biome"] }
```

## Library

- `defineGates`, `parseArgs`, `selectChecks`: the registry the `kithtown-gates` command runs. A check marked `first` runs alone before the rest (it writes files others read); if it fails, the rest are skipped, unless it says `blocks: false`. A config's `prepare` (`{ cmd, does }`) runs once before any check, whatever is selected (bringing generated files current, say); its failure stops the run. In GitHub Actions every check's output prints in a collapsed group, and a failure also as an annotation.
- `RuleSet`: rules where every one must find nothing, and every exemption carries a written reason.
- `loadWorkflowContext`, `isObject`, `stepsOf`: `.github/` parsed once, for a site's own workflow rules.

## Built-in gates

A check runs a command (`cmd`) or a function in-process (`run`). The kit's built-in gates are `run` checks: each factory returns a whole registry entry, so a site configures one in `gates.config.ts` and keeps no script of its own. Each takes `profiles` and, optionally, `areas`, `id`, `guards` and `fix`.

```ts
import { defineGates, fileSize, migrations, testLayout } from 'kithtown/gates'

const ALL = ['full', 'fast', 'ci']
export default defineGates({
  profiles: ALL,
  checks: [
    fileSize({ max: 600, overBudget: { 'src/big.ts': 655 }, floor: 400, profiles: ALL }),
    testLayout({ floor: 300, script: 'bun test', profiles: ALL }),
    migrations({ dir: 'apps/web/migrations', profiles: ALL })
  ]
})
```

| Gate | Holds |
|-|-|
| `textFloor` | No text set under `min` pixels (12), in stylesheets, components and text tokens (`--st-text-sm`). |
| `styleScale` | Every size of text is a step of the site's own scale, and with `spacing` and `corners` every gap and corner too. The scale is the site's: `text: { tokens: ['--text-ui', …], values, except }`. Reads stylesheets, a component's `<style>` and sizes written out in `style={{ … }}`; print has its own sizes. An `except` names a selector and says why, and fails once it excuses nothing. |
| `fileSize` | No source file over `max` lines (600); a file already over is held at its size in `overBudget`, and an entry with slack fails. Tests and generated files are not held. |
| `testLayout` | Every `*.test.ts(x)` sits in `__tests__/`, no other file `bun test` would run, and (with `script`) every workspace's `test` script is that one. |
| `observability` | Browser errors reach Workers Issues: the module posts to `ERROR_REPORT_PATH`, every entry (a module, or an `.astro` file's scripts) calls the init, the Worker routes the report; with `headers`, the CSP lets it and Web Analytics through; with `wranglers` (a `wrangler.jsonc` or `cloudflare.config.ts` each), Logs, Issues and source maps are on. Reads TypeScript parsed, so it runs under Bun. |
| `workflows` | From one YAML parse of `.github/`: `aggregator`, the aggregate job `needs:` every CI job and the declared ruleset requires it (and has every other gate's workflow); `pinning` (on by default), every `bunx`/`npx` tool the lockfile doesn't resolve carries an exact version; `secretsEnv`, a job reads an Environment secret only inside that Environment, no job reads a retired one, and the sentinel maps them all from outside. `extra` adds a site's own invariants on the same parse. Runs under Bun. |
| `docDrift` | What the docs tell a reader is still true. Over the live docs (root and workspace `AGENTS.md`/`CLAUDE.md`, `README.md`, `.claude/rules/`, plus `docs`) and `.claude/hooks/`: `paths`, every backticked repo path exists unless the words beside it mark it history or a plan; `scripts`, every `bun run`, `bun --filter` and (with `registry`) `bun run check <id>` is real; `fixes` (with `registry`), the gates' own fix hints name real paths and commands; `links`, every relative link in a tracked `.md` lands on a file and heading; `size`, `CLAUDE.md` and rules within their character budgets. `extra` adds a site's own doc rules.  |
| `workers` | Every Cloudflare Worker in `workers` (`apps/web`, …) keeps one shape: each app with a `cloudflare.config.ts` or `wrangler.jsonc` is listed and each listed one exists, `main` (`entrypoint`) is `src/worker/index.ts` and exists, `workers_dev` is explicit, every app has the `dev`/`test`/`typecheck`/`deploy` scripts (`deploy` alike), a `wrangler.jsonc` Worker's `worker-configuration.d.ts` is committed, the compatibility date and flags, `observability` and `upload_source_maps` are equal across them (a diff when not), and Logs, Issues and source maps are on. Each rule's setting can be changed. Runs under Bun. |
| `bundleSize` | The build's JavaScript (`dist/_astro/*.js`, read from disk) within a budget: `maxBytes`, `maxLargest`, `maxCount`, and `forbidden` chunks. Runs after the build. What one page loads is `bundleTotals`, below. |
| `migrations` | Against `origin/main`: no D1 migration edited or deleted, a new one numbered after them and named `NNNN_snake_case.sql`, a drop or rename only with a `-- contract:` line. Skips locally (fails in CI) when main can't be read. |

A scanning gate takes a `floor` (it fails when it scanned fewer files than that, so a renamed folder can't leave it green having checked nothing). Files are read with `git ls-files`, tracked and new.

## Hygiene gates

- No rules text: no file under `rules/` (where a site checks out the private rules text) is tracked by git.
- One way to Discord: sites reach Discord through `kithtown/bot`, never `@randsum/discord` (no import, no dependency).

## Playwright (`kithtown/gates/playwright`)

The kit's half of a site's browser specs. The preset, axe scan, `shot` and `gallery` are generic and live in `jrvs-works-ci/playwright`; this adds what only kit sites agree on.

```ts
import { scanPages } from 'jrvs-works-ci/playwright/axe'
import { kitSettled, needlessScroll } from 'kithtown/gates/playwright'

const { violations } = await scanPages({ browser, baseURL, pages: ['/'], settled: kitSettled })
await page.goto('/about/')
expect(await needlessScroll(page)).toEqual([])
```

- `kitSettled(page, { timeout })`: an Astro page is settled once its `load`/`idle`/`only` islands and on-screen `visible` ones have mounted (`interaction` islands never wait), no `[role=status][aria-label=Loading]` skeleton shows and nothing is `aria-busy`.
- `needlessScroll(page, { room })`: the No needless scrolling rule as findings, `[]` when it holds. What fails:
  - a page that scrolls with more than 160px of nothing between the last thing drawn and the footer (or the page's end), or that would fit the screen with 48px there (`room` sets both);
  - a page that scrolls only over an empty foot of its own footer, past 48px of padding;
  - a short page whose footer is not at the foot of the screen;
  - a fixed or sticky footer.

  `room: false` is for a page that fills the window by design (an empty map): only its footer is held. Drawn is text, a picture, a control, a rule or a painted box with nothing drawn in it, read through shadow roots. A painted box with content counts down to its last content only, since a page's own ground is one: raise `room` for a page that ends in a tall panel. Wait until the page has drawn before calling it; it goes to the foot itself, and waits for what mounts there.
- `bundleTotals(page)`: the JavaScript the page has loaded (each chunk under `prefix`, default `/_astro/`, once, uncompressed, from Resource Timing), for a spec to hold to a budget. A dev server serves modules from source, so measure a production build.

## Workers Builds (`kithtown/gates/workers-builds`)

Cloudflare Workers Builds runs one command per dashboard line; point each at a script in the site's repo, so what a build does is reviewed in git. `deployPreset` is the whole command table most sites need, from their settings:

```ts
// tools/workers-builds.ts
import { deployPreset, nodeShell, workersBuilds } from 'kithtown/gates/workers-builds'

const run = workersBuilds(
  deployPreset({
    root: ROOT,
    site: {
      dir: 'apps/web',
      commitVar: 'PUBLIC_COMMIT_REF', // the release every error report names
      database: { production: 'shared', preview: 'shared-preview' }, // migrated before each deploy
      preview: { worker: 'lantern', subdomain: 'you.workers.dev', originVar: 'PUBLIC_SITE_ORIGIN' },
      afterDeploy: (env, sh) => sh.run(['bash', 'tools/smoke.sh'])
    },
    bot: { dir: 'apps/discord-bot', worker: 'lantern-bot', afterDeploy: (env, sh) => sh.run(['bun', 'run', 'register'], { cwd: BOT }) }
  }),
  { script: 'bun tools/workers-builds.ts' }
)
if (import.meta.main) process.exit(run(process.argv.slice(2), process.env, nodeShell(ROOT)))
```

It gives `build` (the site's build with its commit, and off production its Preview's origin; `fullHistory` unshallows first, `beforeBuild` runs in CI only), `deploy` (production only: the database's migrations, `wrangler deploy`, `afterDeploy`), `preview` with `site.preview` (never production: the Previews' database, then `deployPreview`) and `deploy-bot` with `bot` (production only, never from another Worker's build). With `site.staging` (`{ worker, vars, headers?, sql? }`) and `database.staging`, `TARGET=staging` sends `build`, `deploy` and `deploy-bot` to the config's `env.staging` instead, never to production: a target it doesn't know, or a staging with no database of its own, is refused. `site.builtConfig` (`apps/web/dist/server/wrangler.json`) makes a deploy check which Worker the build is for. A database's `migrate` replaces `wrangler d1 migrations apply <name> --remote`. With `cf: true` the Workers are `cloudflare.config.ts` and every step runs on Cloudflare's `cf` instead: the databases are named by id, staging builds with `--mode staging`, each Worker ships as built once its name is checked, staging gets its `noindex` header without `headers`, and the site answers the commit it runs at `/release.json` (`{"commit":"<sha>"}`); `site.preview` can't be used. `site.carry` (`{ production, staging?, prefix? }`, with `cf`) runs `carry-assets` on the build just before it ships. A site whose builds need more writes its own table for `workersBuilds`, each command a function of the environment and the `Shell`.

| Export | What it does |
|-|-|
| `nodeShell(root)` | Runs and reads commands (the `Shell` a site's tests replace) |
| `targetOf(env)` | `TARGET` as `production` (the default) or `staging`; anything else throws |
| `deployPreset(options)` | The command table above |
| `workersBuilds(commands, { script })` | The command table as a CLI: exit 0, 1 on `FATAL:`, 2 for usage |

### The last release's files (`kithtown gates carry-assets`)

A Worker version serves only its own files, so for a minute or two after a deploy a browser holding the old HTML asks for a stylesheet that went with the old release, and shows a bare page. `carry-assets <build folder> --site=https://lantern.town --prefix=/_astro/` copies the live release's hashed files into the build before it ships, and writes `/release-assets.json`, the list the next deploy reads. A file goes a day after the release that replaced it. A live site it can't read is a line in the log, never a failed deploy. New HTML that asks a location still on the old release is `firstLoadHeadScript`'s to catch (`kithtown/worker/errors/browser`).

Runs under Node 20+ and Bun. MIT. Part of [the Kith Framework](https://dev.kith.town).
