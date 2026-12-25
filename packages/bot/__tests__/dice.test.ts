import { DICE_LIMITS, notationProblem } from '../src/dice'
import { describe, expect, test } from 'bun:test'
import { type DiceResult, rollNotation } from '../src/index'

/** The roll, failing the test when it was refused. */
function rolled(notation: string, randomFn?: () => number): DiceResult {
  const result = rollNotation(notation, randomFn ? { randomFn } : {})
  if ('problem' in result) throw new Error(result.problem)
  return result
}

/** Always the top face. */
const high = (): number => 0.999999

describe('notationProblem', () => {
  test('accepts ordinary notation', () => {
    expect(notationProblem('2d8+3')).toBeNull()
    expect(notationProblem('4d6L')).toBeNull()
    expect(notationProblem('4d6Lx6')).toBeNull()
  })

  test('reads Foundry’s spellings', () => {
    expect(notationProblem('2d20kh1')).toBeNull()
    expect(notationProblem('4d6dl1')).toBeNull()
    expect(notationProblem('3d6x')).toBeNull()
    expect(rolled('2d20kh1', high).dropped).toEqual([[20]])
  })

  test('wants arithmetic last, after every modifier', () => {
    expect(notationProblem('4d6L+2')).toBeNull()
    expect(notationProblem('1d20+1d6')).toBeNull()
    for (const notation of ['4d6+2L', '5d10+2S{7}', '1d20-1H', '3d6*2!']) {
      expect(notationProblem(notation)).toContain('last')
    }
    expect(notationProblem('2d6+')).toBe('The notation ends where more is expected.')
  })

  test('names what is wrong', () => {
    expect(notationProblem('fireball')).toContain('dice notation')
    expect(notationProblem(`${'1d6+'.repeat(10)}1`)).toContain('characters')
    expect(notationProblem('101d6')).toContain(`${DICE_LIMITS.dice} dice`)
    expect(notationProblem('60d6+60d8')).toContain(`${DICE_LIMITS.dice} dice`)
    expect(notationProblem('1d1001')).toContain(`${DICE_LIMITS.sides} sides`)
    expect(notationProblem('1d6x11')).toContain('groups')
  })

  test('holds every die form to the caps', () => {
    for (const notation of ['101d%', '101dF', '101g6', '101DD6']) {
      expect(notationProblem(notation)).toContain('dice in a roll')
    }
    expect(notationProblem('9999999d%')).toContain('at most 10000 dice')
    expect(notationProblem('2DD1001')).toContain('sides')
  })

  test('refuses a one-sided die that rolls again forever', () => {
    for (const notation of ['100d1!', '100g1', '1d1W']) {
      expect(notationProblem(notation)).toContain('roll again')
    }
    expect(notationProblem('3d6!')).toBeNull()
    expect(notationProblem('3d6!!')).toBeNull()
  })

  test('refuses conditional explodes and named faces', () => {
    expect(notationProblem('100d6!{>0}')).toContain('top face')
    expect(notationProblem('100d6!!{>0}')).toContain('top face')
    expect(notationProblem('100d6x>1')).toContain('top face')
    expect(notationProblem('3d{a,b,c}')).toContain('numbered')
  })

  test('refuses arithmetic a list of dice and a sum cannot show', () => {
    for (const notation of ['(1d8+4)*2', '1d6*1d6', '{1d20,1d20}kl+5']) {
      expect(notationProblem(notation)).toContain('added or taken away')
    }
    expect(notationProblem('1d20-1d4+2')).toBeNull()
  })

  test('trims what it is given', () => {
    expect(notationProblem(' 2d6 ')).toBeNull()
    expect(rolled(' 2d6 ', high).notation).toBe('2d6')
  })

  test('takes its own limits', () => {
    expect(notationProblem('3d6', { ...DICE_LIMITS, dice: 2 })).toContain('2 dice')
  })
})

describe('rollNotation', () => {
  test('rolls with RANDSUM and reports kept and dropped dice', () => {
    const result = rolled('4d6L', high)
    expect(result.total).toBe(18)
    expect(result.rolls).toEqual([[6, 6, 6]])
    expect(result.dropped).toEqual([[6]])
    expect(result.steps.length).toBeGreaterThan(0)
  })

  test('adds a flat modifier into the total', () => {
    expect(rolled('2d8+3', high).total).toBe(19)
  })

  test('lists only dice a drop or keep threw away, not rerolled ones', () => {
    expect(rolled('4d6R{<3}').dropped).toEqual([[]])
  })

  test('says why when it refuses', () => {
    expect(rollNotation('101d6')).toEqual({ problem: notationProblem('101d6') ?? '' })
    expect(rollNotation('fireball')).toHaveProperty('problem')
    expect(rollNotation('5d3U')).toEqual({
      problem: '5 dice cannot all differ on a die of 3 faces.'
    })
  })

  test('refuses a roll that grows past the pool, or a total too big to show', () => {
    const tight = { ...DICE_LIMITS, pool: 5 }
    expect(rollNotation('3d6!', { limits: tight, randomFn: high })).toEqual({
      problem: 'That roll grew past 5 dice.'
    })
    expect(rollNotation('100d1000*999999999999', { randomFn: high })).toHaveProperty('problem')
  })
})
