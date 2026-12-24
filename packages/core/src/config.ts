import { isSlug } from './slug'

/** One book a `Source.book` may name. */
export interface Book {
  readonly title: string
  readonly edition: string
  readonly pages: number
  readonly url?: string
}

/** One published version of the SRD; the dataset API serves each at `/api/<version>/`. */
export interface Edition {
  /** As the publisher numbers it: "2.0", "2.0a". */
  readonly version: string
  /** Keys of `GameConfig.books` in this edition. */
  readonly books: readonly string[]
  /** ISO date printed on the edition, e.g. "2026-08-25". */
  readonly date: string
  readonly errata: readonly { readonly title: string; readonly url: string }[]
}

/** What a game's licence requires of every page and API file. */
export interface LicenceManifest {
  readonly name: string
  readonly url: string
  /** Shown in the footer and in every API file. */
  readonly attribution: string
  /** e.g. "not affiliated with" lines. */
  readonly notices: readonly string[]
  /** Whether the SRD may be reproduced word for word; picks the fidelity mode. */
  readonly text: 'verbatim' | 'paraphrase'
  /** `false` blocks paid features. */
  readonly commercial: boolean
  /** Content left out, each with its reason in the site's docs. */
  readonly excluded: readonly string[]
  /** A badge the licence requires, if any. */
  readonly logo?: string
}

/** Where the private rules text lives; read locally for search and fidelity checks only. */
export interface RulesRepo {
  readonly repo: string
  readonly extracted: string
}

/**
 * An SRD published as open web pages rather than private PDFs (`@kithtown/rules/web` imports
 * it). Its book's `pages` counts its web pages, and a `Source.page` is one of them, counted from
 * 1 in the SRD's own order.
 */
export interface WebRules {
  /** The SRD's home page: "https://srd.example". */
  readonly web: string
}

/** Where a game's rules text comes from: a private rules repo or the open web. */
export type RulesSource = RulesRepo | WebRules

/** Whether the rules are a web SRD. */
export function isWebRules(rules: RulesSource): rules is WebRules {
  return 'web' in rules
}

/** Everything game-specific a site tells the kit. A game is a config, its schemas and its pages. */
export interface GameConfig {
  /** Registry id: "salvage-union", "daggerheart". */
  readonly id: string
  /** Human name: "Salvage Union". */
  readonly name: string
  /** Canonical origin: "https://salvageunion.io". */
  readonly site: string
  readonly books: Readonly<Record<string, Book>>
  /** Oldest first, newest last. */
  readonly editions: readonly Edition[]
  readonly licence: LicenceManifest
  readonly rules: RulesSource
}

/** Thrown by `defineGame` with every problem found, not only the first. */
export class GameConfigError extends Error {
  readonly problems: readonly string[]
  constructor(id: string, problems: readonly string[]) {
    super(`Game config "${id}" is invalid:\n- ${problems.join('\n- ')}`)
    this.name = 'GameConfigError'
    this.problems = problems
  }
}

/** Every problem with `config`, or an empty list. */
export function gameConfigProblems(config: GameConfig): string[] {
  const problems: string[] = []
  if (!isSlug(config.id)) problems.push(`id "${config.id}" is not a slug`)
  if (!URL.canParse(config.site)) problems.push(`site "${config.site}" is not a URL`)
  if (config.editions.length === 0) problems.push('editions is empty')
  const versions = new Set<string>()
  for (const edition of config.editions) {
    if (versions.has(edition.version)) problems.push(`edition ${edition.version} is listed twice`)
    versions.add(edition.version)
    for (const book of edition.books) {
      if (!(book in config.books))
        problems.push(`edition ${edition.version} names unknown book "${book}"`)
    }
  }
  const dates = config.editions.map(edition => edition.date)
  if (dates.some((date, i) => i > 0 && date < (dates[i - 1] ?? ''))) {
    problems.push('editions are not oldest first')
  }
  for (const [key, book] of Object.entries(config.books)) {
    if (!Number.isInteger(book.pages) || book.pages < 1)
      problems.push(`book "${key}" has no page count`)
  }
  if (!URL.canParse(config.licence.url)) problems.push('licence.url is not a URL')
  if (config.licence.attribution.trim() === '') problems.push('licence.attribution is empty')
  if (isWebRules(config.rules) && !URL.canParse(config.rules.web))
    problems.push(`rules.web "${config.rules.web}" is not a URL`)
  return problems
}

/** Checks a game config and returns it unchanged; throws `GameConfigError` when it is invalid. */
export function defineGame<const T extends GameConfig>(config: T): T {
  const problems = gameConfigProblems(config)
  if (problems.length > 0) throw new GameConfigError(config.id, problems)
  return config
}
