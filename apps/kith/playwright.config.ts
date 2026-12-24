import { defineConfig } from '@playwright/test'
import { sitePreset } from 'jrvs-works-ci/playwright'

/**
 * Kith's browser specs, on the family's shared preset
 * (`jrvs-works-ci/playwright`: specs are `e2e/*.e2e.ts`, a desktop and a
 * Pixel 7 run each, a test that passes only on a retry fails CI).
 *
 * One server answers locally and in CI: `cf dev` over the built site
 * (`dist/`, the Worker's assets), the Worker as it deploys, with its local
 * D1. The specs read only pages a signed-out visitor sees.
 */
const port = 4420

/** `E2E_SHARD=1/2` runs that part of the specs: CI splits them over runners. */
const [part, parts] = (process.env.E2E_SHARD ?? '').split('/').map(Number)
const shard = part && parts ? { current: part, total: parts } : null

export default defineConfig(
  sitePreset({
    port,
    dev: `[ -d dist ] || bun run build; bunx cf dev --port ${port}`,
    ci: `[ -d dist ] || bun run build; bunx cf dev --port ${port}`,
    overrides: { shard }
  })
)
