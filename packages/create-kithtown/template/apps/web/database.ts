/**
 * The site's D1 database, the one place its id is written: cloudflare.config.ts binds it, the
 * deploy (tools/workers-builds.ts) and `bun run dev` apply `migrations/` to it.
 *
 * The id is a stand-in, enough to work on this computer. Before the first deploy, make the
 * database with `bunx cf d1 create --name {{worker}}-shared` and put the `uuid` it prints here.
 */
export const DATABASE = {
  name: '{{worker}}-shared',
  id: '00000000-0000-4000-8000-000000000000'
} as const
