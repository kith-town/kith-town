/**
 * The site's D1 databases, the one place their ids are written: cloudflare.config.ts binds them, the
 * deploy (tools/workers-builds.ts) and `bun run dev` apply `migrations/` to them.
 *
 * The ids are stand-ins, enough to work on this computer. Before the first deploy, make each
 * database with `bunx cf d1 create --name <its name>` and put the `uuid` it prints here.
 */
export const DATABASES = {
  production: { name: '{{worker}}-shared', id: '00000000-0000-4000-8000-000000000000' },
  staging: { name: '{{worker}}-shared-staging', id: '00000000-0000-4000-8000-000000000001' }
} as const
