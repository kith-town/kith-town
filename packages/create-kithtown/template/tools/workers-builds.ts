#!/usr/bin/env bun
/**
 * The commands that build and deploy the two Workers: the kit's `deployPreset`
 * from this site's settings. `.github/workflows/deploy.yml` runs them once CI is
 * green on main, so what a deploy does is reviewed here, in git.
 *
 * - `build`: the site, its commit as `PUBLIC_COMMIT_REF`, the release every
 *   browser error report names.
 * - `deploy` (main only): the database's migrations, so the Worker never runs
 *   ahead of its tables, then `cf deploy` of that build.
 * - `deploy-bot` (main only): the bot's Worker, then its slash commands when the
 *   deploy holds the Discord client.
 *
 * Usage: bun tools/workers-builds.ts <build|deploy|deploy-bot>
 */
import { resolve } from 'node:path'
import { deployPreset, nodeShell, workersBuilds } from 'kithtown/gates/workers-builds'
import { DATABASE } from '../apps/web/database'

const ROOT = resolve(import.meta.dir, '..')
const BOT = 'apps/discord-bot'

const run = workersBuilds(
  deployPreset({
    root: ROOT,
    cf: true,
    site: {
      dir: 'apps/web',
      worker: '{{worker}}',
      commitVar: 'PUBLIC_COMMIT_REF',
      commitLength: 12,
      database: { production: DATABASE.id },
      // The last release's styles and scripts stay a day: a page from just before a deploy still finds them.
      carry: { production: 'https://{{domain}}' }
    },
    bot: {
      dir: BOT,
      worker: '{{worker}}-discord-bot',
      afterDeploy(env, sh) {
        if (env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET)
          sh.run(['bun', 'run', 'register'], { cwd: resolve(ROOT, BOT) })
        else console.log('Discord client not set: slash commands left as registered.')
      }
    }
  }),
  { script: 'bun tools/workers-builds.ts' }
)

if (import.meta.main) process.exit(run(process.argv.slice(2), process.env, nodeShell(ROOT)))
