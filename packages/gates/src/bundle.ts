import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { BundleBudget, BundleTotals } from './budget'
import { bundleFindings } from './budget'
import type { CheckContext, CheckSpec } from './registry'
import type { GateEntry } from './repo'
import { builtinCheck, report } from './repo'

/** Where the built chunks are and what they may weigh. */
export interface BundleSizeOptions extends GateEntry, BundleBudget {
  /** The build's chunk folder, relative to the root. Default `dist/_astro`, Astro's. */
  readonly dir?: string
}

/** The `.js` files directly in `dir`, as `BundleTotals`; null when the folder is missing. */
export function builtTotals(dir: string): BundleTotals | null {
  if (!existsSync(dir)) return null
  const names = readdirSync(dir)
    .filter(name => name.endsWith('.js'))
    .sort()
  const sizes = names.map(name => statSync(join(dir, name)).size)
  return {
    count: names.length,
    bytes: sizes.reduce((sum, n) => sum + n, 0),
    names,
    largest: sizes.length > 0 ? Math.max(...sizes) : 0
  }
}

/** Runs the bundle-size gate at `context.root`. */
export function runBundleSize(context: CheckContext, options: BundleSizeOptions): number {
  const dir = options.dir ?? 'dist/_astro'
  const totals = builtTotals(join(context.root, dir))
  if (totals === null) {
    context.error(`bundle-size: no ${dir}: build the site first`)
    return 1
  }
  // A site with no client JavaScript writes no chunk: nothing to hold.
  if (totals.count === 0) {
    context.log(`bundle-size: no chunks in ${dir}`)
    return 0
  }
  return report(
    context,
    'bundle-size',
    bundleFindings(totals, options),
    `${totals.count} chunks, ${Math.round(totals.bytes / 1024)} KB, the largest ${Math.round(totals.largest / 1024)} KB`
  )
}

/**
 * The whole build's JavaScript within a budget: its total, its biggest chunk, its chunk count,
 * and chunks it must never have, read from the built files (uncompressed). A cheap guard with no
 * browser; what one page loads is `bundleBudget` in `@kithtown/gates/playwright`. Runs after
 * the build.
 */
export function bundleSize(options: BundleSizeOptions): CheckSpec {
  return builtinCheck(
    {
      id: 'bundle-size',
      guards: "the build's JavaScript stays within its budget: total, largest chunk, chunk count",
      fix: 'split or drop what grew (an eager import, a new dependency), or raise the budget on purpose'
    },
    options,
    context => runBundleSize(context, options)
  )
}
