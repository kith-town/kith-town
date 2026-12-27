#!/usr/bin/env bun
/**
 * Opens a site's pages in Chromium, at desktop and phone width, and says which ones are broken.
 *
 *   bun scripts/look.ts <kith|duality|su> <staging|production> [--commit <sha>] [--out <folder>] [/path …]
 *
 * Opens the site's usual pages and any `/path` given. A page fails when it answers anything but 200, has no
 * heading, throws, logs an error, or asks its own site for a file that isn't there. With `--commit`
 * the site has to say it runs that commit (`/release.json`). Each page is saved as a PNG in `--out` (`.shots/look`).
 *
 * Signed out, and only reads. `look.yml` runs it on GitHub, where `scripts/release.sh` waits for
 * it; it runs the same in a cloud thread, whose own Chromium can reach the sites. docs/RELEASING.md.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Browser } from '@playwright/test'
import { launchBrowser, loadForShot } from 'jrvs-works-ci/playwright/browser'

const SITES = {
  kith: {
    staging: 'https://staging.kith.town',
    production: 'https://kith.town',
    pages: ['/', '/sign-in/', '/privacy']
  },
  duality: {
    staging: 'https://staging.duality.town',
    production: 'https://duality.town',
    pages: ['/', '/classes/', '/classes/bard/', '/build/', '/campaigns/', '/whats-new/']
  },
  su: {
    staging: 'https://staging.salvageunion.io',
    production: 'https://salvageunion.io',
    pages: ['/', '/chassis/', '/chassis/mule/', '/build/', '/campaigns/', '/changelog/']
  }
} as const

const WIDTHS = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 }
} as const

const USAGE =
  'usage: bun scripts/look.ts <kith|duality|su> <staging|production> [--commit <sha>] [--out <folder>] [/path …]'

export interface Look {
  readonly origin: string
  readonly pages: readonly string[]
  readonly commit?: string
  readonly out: string
}

export function parseArgs(argv: readonly string[]): Look {
  const [site = '', where = '', ...rest] = argv
  if (!Object.hasOwn(SITES, site) || (where !== 'staging' && where !== 'production'))
    throw new Error(USAGE)
  const { pages, ...origins } = SITES[site as keyof typeof SITES]
  const paths = new Set<string>(pages)
  let commit: string | undefined
  let out = '.shots/look'
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] ?? ''
    if (arg === '--commit') {
      commit = rest[++i] ?? ''
      if (!/^[0-9a-f]{7,40}$/.test(commit)) throw new Error(`--commit needs a commit\n${USAGE}`)
    } else if (arg === '--out') {
      out = rest[++i] ?? ''
      if (!out) throw new Error(`--out needs a folder\n${USAGE}`)
    } else if (/^\/(?!\/)/.test(arg)) paths.add(arg)
    else throw new Error(`'${arg}' is no /path\n${USAGE}`)
  }
  return { origin: origins[where], pages: [...paths], out: resolve(out), ...(commit && { commit }) }
}

/** What is wrong with one page at one width. */
export async function lookAt(
  browser: Browser,
  url: string,
  viewport: { width: number; height: number },
  png: string
): Promise<string[]> {
  const wrong = new Set<string>()
  const { origin } = new URL(url)
  const context = await browser.newContext({ viewport })
  try {
    const page = await context.newPage()
    page.on('pageerror', error => wrong.add(`threw: ${error.message}`))
    page.on('console', message => {
      // What failed to load is judged below, by its address: a script blocked elsewhere is no fault here.
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
        wrong.add(`logged: ${message.text().slice(0, 300)}`)
    })
    page.on('response', response => {
      const asked = new URL(response.url())
      // Signed out, a game site's session answers 401.
      const signedOut = response.status() === 401 && /^\/auth\/session\/?$/.test(asked.pathname)
      if (asked.origin === origin && response.status() >= 400 && !signedOut)
        wrong.add(`${response.status()} from ${asked.pathname}`)
    })
    const response = await loadForShot(page, url, { timeout: 40_000 })
    if (response?.status() !== 200) wrong.add(`answered ${response?.status() ?? 'nothing'}`)
    if ((await page.locator('h1').count()) === 0) wrong.add('has no heading')
    await page.screenshot({ path: png, fullPage: true })
  } catch (error) {
    wrong.add(error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error))
  } finally {
    await context.close()
  }
  return [...wrong]
}

/** Why the site isn't on `commit`, or nothing when it is. A release takes a minute to reach everywhere. */
export async function runs(
  origin: string,
  commit: string,
  { tries = 8, pause = 15_000 }: { tries?: number; pause?: number } = {}
): Promise<string | undefined> {
  let said = ''
  for (let i = 0; i < tries; i++) {
    if (i > 0) await Bun.sleep(pause)
    try {
      const response = await fetch(`${origin}/release.json`, {
        signal: AbortSignal.timeout(20_000)
      })
      const body = response.ok ? ((await response.json()) as { commit?: unknown } | null) : null
      said = String(body?.commit ?? '')
    } catch {
      // No answer, or a page in the file's place.
      said = ''
    }
    if (said.startsWith(commit)) return undefined
  }
  return said ? `runs ${said}, not ${commit}` : `doesn't say which commit it runs, so not ${commit}`
}

export async function look({ origin, pages, commit, out }: Look): Promise<number> {
  const stale = commit && (await runs(origin, commit))
  if (stale) {
    console.error(`FAIL ${origin} ${stale}`)
    return 1
  }
  mkdirSync(out, { recursive: true })
  const browser = await launchBrowser()
  let failed = 0
  try {
    const jobs = pages.flatMap(path =>
      Object.entries(WIDTHS).map(([name, viewport]) => ({ path, name, viewport }))
    )
    const next = async (): Promise<void> => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const slug = job.path.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'home'
        const png = join(out, `${new URL(origin).hostname}-${slug}-${job.name}.png`)
        const wrong = await lookAt(browser, origin + job.path, job.viewport, png)
        if (wrong.length === 0) console.log(`  ok   ${job.path} ${job.name}: ${png}`)
        else {
          failed++
          console.error(`  FAIL ${job.path} ${job.name}: ${wrong.join('; ')}`)
        }
      }
    }
    await Promise.all([next(), next(), next(), next()])
  } finally {
    await browser.close()
  }
  console.log(failed ? `${origin}: ${failed} failed` : `${origin}: every page is well`)
  return failed ? 1 : 0
}

if (import.meta.main) {
  try {
    process.exit(await look(parseArgs(process.argv.slice(2))))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(2)
  }
}
