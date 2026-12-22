import { existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { WranglerObservability } from '@kithtown/worker/errors/check'

/** A config, or the function that makes it, called with production's context. */
function resolveConfig(path: string, input: unknown): unknown {
  const config: unknown =
    typeof input === 'function' ? input({ mode: 'production', isPreview: false }) : input
  if (config instanceof Promise) throw new Error(`${path} is async; make it sync`)
  return config
}

/** A config module's default export, resolved. */
function runConfig(path: string): unknown {
  return resolveConfig(path, (createRequire(path)(path) as { default?: unknown }).default)
}

const snake = (key: string): string => key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)

/** Settings keyed by names of the Worker's own, which stay as written. */
const NAMED: ReadonlySet<string> = new Set(['env', 'exports'])

/** An object with its keys in `wrangler.jsonc`'s snake_case, all the way down. */
function snakeKeys(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [snake(key), snakeKeys(v)]))
}

/** A Worker's settings under their `wrangler.jsonc` keys; one the config leaves out is absent. */
export type WranglerSettings = WranglerObservability & Readonly<Record<string, unknown>>

/**
 * A `cloudflare.config.ts` as the `wrangler.jsonc` it stands for, run for its production mode.
 * Source maps are the bundler's: a `wrangler.config.ts` beside it sets them, and without one
 * they are on for a Vite or Astro app (Cloudflare's Vite plugin writes them) and off for the rest.
 */
export function readCloudflareConfig(path: string): WranglerSettings {
  const input = (runConfig(path) as { worker?: unknown }).worker
  const worker = resolveConfig(path, input) as Record<string, unknown> | undefined
  const bundler = join(dirname(path), 'wrangler.config.ts')
  const maps = existsSync(bundler)
    ? (runConfig(bundler) as { uploadSourceMaps?: boolean }).uploadSourceMaps === true
    : readdirSync(dirname(path)).some(name => /^(vite|astro)\.config\.[cm]?[jt]s$/.test(name))
  const { entrypoint, ...rest } = worker ?? {}
  const settings = {
    ...Object.fromEntries(
      Object.entries(rest).map(([key, value]) => [
        snake(key),
        NAMED.has(key) ? value : snakeKeys(value)
      ])
    ),
    main: entrypoint,
    upload_source_maps: maps
  }
  return Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined))
}
