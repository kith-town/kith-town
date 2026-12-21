/**
 * Bundle budgets, pure: what a site's JavaScript may weigh, checked against totals read in a
 * browser (`bundleBudget` in `./playwright`) or from the built files (`bundleSize`).
 */

/** The JavaScript a page has pulled in, as a budget reads it. */
export interface BundleTotals {
  /** Distinct chunks requested. */
  count: number
  /** Their uncompressed bytes, summed. */
  bytes: number
  /** Their file names (after the assets prefix), for "never loads" checks. */
  names: string[]
  /** The biggest single chunk: the code-splitting tripwire. */
  largest: number
}

/** What a page may load. Every limit is optional; bytes are uncompressed. */
export interface BundleBudget {
  /** Total bytes of every chunk. */
  maxBytes?: number
  /** Bytes of the biggest one. */
  maxLargest?: number
  /** How many chunks. */
  maxCount?: number
  /** Chunks it must never load: a name prefix (`chassis-`) or a pattern. */
  forbidden?: readonly (string | RegExp)[]
}

/**
 * Each way `totals` breaks `budget`, or [] when it holds. A page that loaded no chunk at all is
 * a finding: the capture saw nothing (a dev server, a changed prefix), and every limit would
 * pass on zero.
 */
export function bundleFindings(totals: BundleTotals, budget: BundleBudget): string[] {
  if (totals.count === 0)
    return ['no chunks under the assets prefix: measure a production build, with the right prefix']
  const found: string[] = []
  const kb = (n: number): string => `${Math.round(n / 1024)} KB`
  if (budget.maxBytes !== undefined && totals.bytes > budget.maxBytes)
    found.push(`${kb(totals.bytes)} of JavaScript, over the ${kb(budget.maxBytes)} budget`)
  if (budget.maxLargest !== undefined && totals.largest > budget.maxLargest)
    found.push(`a ${kb(totals.largest)} chunk, over the ${kb(budget.maxLargest)} budget for one`)
  if (budget.maxCount !== undefined && totals.count > budget.maxCount)
    found.push(`${totals.count} chunks, over the budget of ${budget.maxCount}`)
  for (const rule of budget.forbidden ?? []) {
    const hits = totals.names.filter(name =>
      typeof rule === 'string' ? name.startsWith(rule) : rule.test(name)
    )
    if (hits.length > 0) found.push(`loads ${hits.join(', ')}, which it must never load`)
  }
  return found
}
