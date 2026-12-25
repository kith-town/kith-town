/**
 * A bot's free-form dice (`2d8+3`, `4d6L`): rolled by @randsum/roller, with
 * caps so one command cannot ask for a million dice. A game's own rolls belong
 * in its @randsum/games spec, served by `gameCommand`.
 */
import type { RandomFn } from '@randsum/roller'
import { isDiceNotation, roll, validateNotation } from '@randsum/roller'

export interface DiceLimits {
  /** Dice in the whole roll, before any explode. */
  readonly dice: number
  /** Sides on one die. */
  readonly sides: number
  /** Characters of notation. */
  readonly length: number
  /** Groups in one roll: `1d20+1d6` is two, `4d6Lx6` six. */
  readonly groups: number
  /** Dice rolled in all, explodes and rerolls included: a roll that grows past this is refused. */
  readonly pool: number
}

export const DICE_LIMITS: DiceLimits = {
  dice: 100,
  sides: 1000,
  length: 40,
  groups: 10,
  pool: 1000
}

/** What was rolled. */
export interface DiceResult {
  readonly notation: string
  readonly total: number
  /** The dice kept, per group. */
  readonly rolls: number[][]
  /** The dice a drop or keep threw away, per group (`4d6L` drops the lowest). */
  readonly dropped: number[][]
  /** RANDSUM's own words for the notation: "Roll 4 6-sided dice", "Drop lowest". */
  readonly steps: string[]
}

/** Why a roll was refused, in words a player can act on. */
export interface DiceProblem {
  readonly problem: string
}

/** Modifiers that roll more dice while a die shows its top face. */
const GROWS = /explode|compound|penetrate|wild/i

/** Modifiers whose removed dice were thrown away, not rerolled or replaced. */
const DISCARDS = new Set<string>(['drop', 'keep'])

const REFUSED = 'That isn’t dice notation. Try `2d8+3` or `1d20`.'

/** A number added, taken or multiplied in, then a modifier after it: `4d6+2L`. */
const ARITHMETIC_FIRST = /[+\-*]\d+[^\d\sdD+\-*/]/

/** Arithmetic comes last, after every modifier: `4d6L+2`, never `4d6+2L`. */
const ARITHMETIC_LAST = 'Put `+2` or `-1` last, after the other modifiers: `4d6L+2`, not `4d6+2L`.'

/**
 * The roller's reason where it cites a rule of the notation, which reads as a sentence (`5d3U`:
 * "5 dice cannot all differ on a die of 3 faces"). Its other messages are for developers.
 */
const IMPOSSIBLE = /": (.+) \(Section [\d.]+\)$/

const SUMS_ONLY =
  'Only dice added or taken away: `2d8+1d6+3`, without parentheses or dice times dice.'

/**
 * Why the notation can't be rolled, or null when it may be. Reads the
 * roller's own parse, so every die form (`d%`, `dF`, `g6`, `DD6`) is held to
 * the caps. A roll that passes can still be refused by {@link rollNotation}
 * when it grows past `pool` or the roller rejects it.
 */
export function notationProblem(raw: string, limits: DiceLimits = DICE_LIMITS): string | null {
  const notation = raw.trim()
  if (notation.length > limits.length) return `At most ${limits.length} characters.`
  const read = validateNotation(notation)
  if (!read.valid) {
    if (ARITHMETIC_FIRST.test(notation)) return ARITHMETIC_LAST
    const reason = IMPOSSIBLE.exec(read.error.message)?.[1]
    return reason ? `${reason}.` : REFUSED
  }
  // `(1d8+4)*2`, `1d6*1d6`: a card that lists the dice and a sum can't show how it got there.
  if (read.expression !== undefined) return SUMS_ONLY
  const groups = read.options
  if (groups.length > limits.groups) return `At most ${limits.groups} groups of dice.`
  let dice = 0
  for (const group of groups) {
    dice += group.quantity ?? 1
    if (group.sides > limits.sides) return `At most ${limits.sides} sides on a die.`
    if (group.dieType === 'custom') return 'Only numbered dice: try `3d6`, not named faces.'
    const growing = Object.entries(group.modifiers ?? {}).filter(([name]) => GROWS.test(name))
    // A condition can make every face roll again (`!{>0}`): only the plain forms, on the top face.
    if (growing.some(([, value]) => value !== true)) {
      return 'Explode on the top face only: `!`, `!!`, `!p` or `x`, without a condition.'
    }
    const grows = growing.length > 0 || group.dieType === 'geometric'
    if (grows && group.sides < 2) return 'A die needs at least 2 sides to roll again.'
  }
  if (dice > limits.dice) return `At most ${limits.dice} dice in a roll.`
  return null
}

export interface NotationRollOptions {
  readonly limits?: DiceLimits
  /** A seeded source for tests and sample replies. */
  readonly randomFn?: RandomFn
}

/** Roll dice notation, or say why not: always a result or a reason to show. */
export function rollNotation(
  raw: string,
  options: NotationRollOptions = {}
): DiceResult | DiceProblem {
  const notation = raw.trim()
  const limits = options.limits ?? DICE_LIMITS
  const problem = notationProblem(notation, limits)
  if (problem) return { problem }
  // Always true after notationProblem; it narrows the string for roll().
  if (!isDiceNotation(notation)) return { problem: REFUSED }
  let result: ReturnType<typeof roll>
  try {
    result = options.randomFn ? roll(notation, { randomFn: options.randomFn }) : roll(notation)
  } catch {
    // The roller's own words are for developers; a player gets the plain refusal.
    return { problem: 'Those dice can’t be rolled that way.' }
  }
  if (!Number.isSafeInteger(result.total)) return { problem: 'That total is too big to show.' }
  if (result.draws.length > limits.pool)
    return { problem: `That roll grew past ${limits.pool} dice.` }
  return {
    notation,
    total: result.total,
    rolls: result.rolls.map(r => r.rolls),
    dropped: result.rolls.map(r =>
      r.steps.flatMap(step =>
        step.kind === 'rolls' && step.modifier && DISCARDS.has(step.modifier) ? step.removed : []
      )
    ),
    steps: result.rolls.flatMap(r => r.description)
  }
}
