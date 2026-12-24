import { readFileSync, writeFileSync } from 'node:fs'
import { proseHash } from './hash'

/**
 * `verbatim`: the book's words. `deviation`: differs only in a way the site's rules name.
 * `authored`: text the site writes itself. `unverified`: drift, recorded with its class and left
 * as a to-do. `unverified-source`: no local text for any book the string cites.
 */
export const VERDICTS = [
  'verbatim',
  'deviation',
  'authored',
  'unverified',
  'unverified-source'
] as const
export type Verdict = (typeof VERDICTS)[number]

/** Reasons that qualify a `verbatim` match. */
export const VERBATIM_REASONS = ['elsewhere', 'other-book', 'artefact'] as const
/** The drift classes an `unverified` near-miss is filed under. */
export const DRIFT_REASONS = [
  'typo',
  'spelling',
  'paraphrase',
  'omission',
  'added-text',
  'split-merged',
  'no-match',
  'stat-mismatch'
] as const
/** The reason an `authored` verdict gives when the string sits under a structural field. */
export const AUTHORED_REASONS = ['structural'] as const
/** Reasons every lock accepts; a site adds its own rule ids (`LockOptions.reasons`). */
export const BASE_REASONS: readonly string[] = [
  ...VERBATIM_REASONS,
  ...DRIFT_REASONS,
  ...AUTHORED_REASONS
]

/** One string's verdict: the hash of the data's text, a stamp, a verdict and maybe a reason. */
export interface LockEntry {
  readonly hash: string
  readonly stamp: string
  readonly verdict: Verdict
  readonly reason?: string
}

/** What a site's lock file holds. */
export interface LockFile {
  readonly $comment?: string
  /** The book file each source was verified against. */
  readonly editions: Readonly<Record<string, string>>
  /** Key to `"<hash> <stamp> <verdict>[ <reason>]"`. */
  readonly entries: Readonly<Record<string, unknown>>
}

/** The lock's fixed parts, which a site sets once. */
export interface LockOptions {
  /** The generated comment every lock file carries; any other value is refused. */
  readonly comment: string
  /** Reason codes beyond `BASE_REASONS`: the site's deviation and ruling ids. */
  readonly reasons?: readonly string[]
}

/** One line per string keeps the diff readable, and a format this narrow cannot carry book text. */
const ENTRY = /^([0-9a-f]{16}) ([0-9a-f]{12}) ([a-z-]+)(?: ([a-z0-9_-]+))?$/

/** A lock entry, or why it does not parse. */
export function parseLockEntry(
  raw: unknown,
  reasons: readonly string[] = BASE_REASONS
): LockEntry | string {
  if (typeof raw !== 'string') return 'not a string'
  const match = ENTRY.exec(raw)
  if (!match) return 'malformed: expected "<16 hex> <12 hex stamp> <verdict>[ <reason>]"'
  const [, hash = '', stamp = '', verdict = '', reason] = match
  if (!(VERDICTS as readonly string[]).includes(verdict)) return `unknown verdict "${verdict}"`
  if (reason !== undefined && !reasons.includes(reason)) return `unknown reason "${reason}"`
  return { hash, stamp, verdict: verdict as Verdict, ...(reason ? { reason } : {}) }
}

/** The lock at `path`, or undefined when it is missing, not JSON, or has no entries object. */
export function readLockFile(path: string): LockFile | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
  const isObject = (value: unknown): value is object =>
    !!value && typeof value === 'object' && !Array.isArray(value)
  if (!isObject(raw)) return undefined
  const file = raw as Partial<LockFile>
  if (!isObject(file.entries)) return undefined
  // `editions` is returned as read: `compareWithLock` reports a bad one.
  return file as LockFile
}

const byKey = <T>([a]: [string, T], [b]: [string, T]): number => (a < b ? -1 : a > b ? 1 : 0)

/** The lock as text: sorted keys, one entry per line. */
export function serializeLock(file: LockFile, options: LockOptions): string {
  const out = {
    $comment: options.comment,
    editions: Object.fromEntries(Object.entries(file.editions).sort(byKey)),
    entries: Object.fromEntries(Object.entries(file.entries).sort(byKey))
  }
  return `${JSON.stringify(out, null, 2)}\n`
}

export function writeLockFile(path: string, file: LockFile, options: LockOptions): void {
  writeFileSync(path, serializeLock(file, options))
}

/**
 * An edition label: a book's file name, or a comma-separated list of them. A name is at most
 * eight words and a period sits only inside a word ("2.0a"), so a sentence does not fit.
 */
const WORD = String.raw`[A-Za-z0-9_'!&()-]+(?:\.[A-Za-z0-9_'!&()-]+)*`
const NAME = `${WORD}(?: ${WORD}){0,7}`
const EDITION = new RegExp(`^${NAME}(?:, ${NAME})*$`)

/** Everything outside `entries` must be inert too: free text anywhere would let book text in. */
function shapeProblems(file: LockFile, options: LockOptions): { key: string; problem: string }[] {
  const out: { key: string; problem: string }[] = []
  for (const key of Object.keys(file)) {
    if (!['$comment', 'editions', 'entries'].includes(key)) {
      out.push({ key, problem: 'unknown top-level key' })
    }
  }
  if (file.$comment !== options.comment) {
    out.push({ key: '$comment', problem: 'not the generated comment' })
  }
  if (!file.editions || typeof file.editions !== 'object' || Array.isArray(file.editions)) {
    out.push({ key: 'editions', problem: 'missing or not an object' })
  } else {
    for (const [key, value] of Object.entries(file.editions)) {
      if (typeof value !== 'string' || !EDITION.test(key) || !EDITION.test(value)) {
        out.push({ key: `editions.${key}`, problem: 'not a book file name' })
      }
    }
  }
  if (!file.entries || typeof file.entries !== 'object' || Array.isArray(file.entries)) {
    out.push({ key: 'entries', problem: 'missing or not an object' })
  }
  return out
}

/** What the lock holds a verdict for: a key and the data's text. */
export interface LockItem {
  readonly key: string
  readonly text: string
}

/** How the data and the lock differ. */
export interface LockDiff<T extends LockItem> {
  /** Strings with no entry, or an entry for different text. */
  readonly unverified: readonly { readonly item: T; readonly was?: LockEntry }[]
  /** Entries for strings that no longer exist. */
  readonly stale: readonly string[]
  /** Entries, or parts of the file, that do not parse. */
  readonly malformed: readonly { readonly key: string; readonly problem: string }[]
  /** Parsed entries. */
  readonly entries: ReadonlyMap<string, LockEntry>
}

/** Holds the data to the lock. Needs no book. */
export function compareWithLock<T extends LockItem>(
  items: readonly T[],
  file: LockFile,
  options: LockOptions
): LockDiff<T> {
  const reasons = [...BASE_REASONS, ...(options.reasons ?? [])]
  const entries = new Map<string, LockEntry>()
  const malformed = shapeProblems(file, options)
  for (const [key, raw] of Object.entries(file.entries ?? {})) {
    const entry = parseLockEntry(raw, reasons)
    if (typeof entry === 'string') malformed.push({ key, problem: entry })
    else entries.set(key, entry)
  }
  const unverified: { item: T; was?: LockEntry }[] = []
  const live = new Set<string>()
  for (const item of items) {
    live.add(item.key)
    const entry = entries.get(item.key)
    if (!entry || entry.hash !== proseHash(item.text)) {
      unverified.push({ item, ...(entry ? { was: entry } : {}) })
    }
  }
  const stale = [...entries.keys()].filter(key => !live.has(key))
  return { unverified, stale, malformed, entries }
}

/** The lock without entries for strings that no longer exist. Needs no book. */
export function pruneLock(file: LockFile, items: readonly LockItem[]): LockFile {
  const live = new Set(items.map(item => item.key))
  return {
    ...file,
    entries: Object.fromEntries(Object.entries(file.entries).filter(([key]) => live.has(key)))
  }
}

/** The verdicts held from growing: each says a string is not the book's words. */
export const RATCHETED = ['deviation', 'unverified', 'unverified-source'] as const
export type RatchetCounts = Record<(typeof RATCHETED)[number], number>

/**
 * One line per ratcheted verdict whose count is off its baseline. A rise fails; a fall fails
 * too, so the gain is locked in.
 */
export function ratchetProblems(baseline: Partial<RatchetCounts>, counts: RatchetCounts): string[] {
  return RATCHETED.flatMap(verdict => {
    const allowed = baseline[verdict] ?? 0
    if (counts[verdict] > allowed) {
      return [`${counts[verdict]} \`${verdict}\` verdicts, baseline ${allowed}: a rise`]
    }
    if (counts[verdict] < allowed) {
      return [`${counts[verdict]} \`${verdict}\` verdicts, baseline ${allowed}: lock the gain in`]
    }
    return []
  })
}
