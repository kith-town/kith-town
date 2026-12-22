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

export default defineConfig(
  sitePreset({
    port,
    dev: `[ -d dist ] || bun run build; bunx cf dev --port ${port}`,
    ci: `[ -d dist ] || bun run build; bunx cf dev --port ${port}`
  })
)
