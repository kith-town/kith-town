import { describe, expect, test } from 'bun:test'
import { all, bySlug } from '../lib/index'
import { problems } from '../lib/problems'

describe('the reference data', () => {
  test('parses, with unique slugs and real citations', () => {
    expect(problems()).toEqual([])
  })

  test('an entry is found by its slug', () => {
    const [first] = all('rules')
    expect(first && bySlug('rules', first.slug)).toBe(first)
    expect(bySlug('rules', 'no-such-rule')).toBeUndefined()
  })
})
