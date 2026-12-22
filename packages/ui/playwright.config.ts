import { defineConfig, type PlaywrightTestConfig } from '@playwright/test'
import { sitePreset } from 'jrvs-works-ci/playwright'

/**
 * The kit's browser specs, on the family's shared preset
 * (`jrvs-works-ci/playwright`: specs are `e2e/*.e2e.ts`, a desktop and a
 * Pixel 7 run each, a test that passes only on a retry fails CI).
 *
 * `e2e/serve.ts` bundles every element from `src/` into one bare page, so a
 * run needs no build of this package (only of `@kithtown/core`).
 */
const port = 4421
const serve = `bun e2e/serve.ts ${port}`

const config: PlaywrightTestConfig = defineConfig(sitePreset({ port, dev: serve, ci: serve }))

export default config
