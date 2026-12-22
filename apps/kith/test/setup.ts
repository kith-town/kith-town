import { applyD1Migrations, env } from 'cloudflare:test'
import { afterEach } from 'vitest'

// Each test file gets an isolated D1; bring it up to the current schema.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)

// A test scripts Discord and Google by replacing `fetch`; the next one starts with the real one.
const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})
