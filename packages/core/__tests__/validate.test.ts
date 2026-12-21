import { describe, expect, test } from 'bun:test'
import {
  findBrokenLinks,
  findDuplicateIds,
  findDuplicateKeys,
  findSelfCitations,
  findSlugCollisions,
  formatDiagnostics,
  groupByCheck,
  type StandardSchemaV1,
  selectChecks,
  validateCollections
} from '../src/index'

// An invented game, "Lantern Hollow".
const dataset = {
  wardens: [
    { id: 'w1', slug: 'ash-warden', name: 'Ash Warden', lanterns: ['moth-lantern'] },
    { id: 'w2', name: 'Ash  Warden', lanterns: ['ghost-lantern'], moves: [{ id: 'w1' }] }
  ],
  lanterns: [{ id: 'l1', slug: 'moth-lantern', name: 'Moth Lantern' }]
}

describe('dataset checks', () => {
  test('findDuplicateIds walks every depth and checks the format', () => {
    const found = findDuplicateIds(dataset, { format: id => /^[a-z]\d$/.test(id) })
    expect(found.map(d => d.path)).toEqual(['[1].moves[0]'])
    expect(found[0]?.message).toContain('also used at wardens [0]')
    const strict = findDuplicateIds({ x: [{ id: 'nope' }, { id: 3 }] }, { format: () => false })
    expect(strict).toHaveLength(2)
    expect(
      findDuplicateIds({ x: [{ id: 'a' }] }, { format: () => false, formatExempt: ['x'] })
    ).toEqual([])
    expect(findDuplicateIds({ x: [{ id: null }] })[0]?.message).toContain('not a string')
    expect(findDuplicateIds({ a: [{ id: 1 }], b: [{ id: '1' }] })).toEqual([])
  })

  test('findSlugCollisions reports slugs one collection shares', () => {
    const found = findSlugCollisions(dataset)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ file: 'wardens', path: 'ash-warden' })
    expect(findSlugCollisions({ a: [{ name: 'X' }], b: [{ name: 'X' }] })).toEqual([])
  })

  test('findSlugCollisions names the rows as labelOf says', () => {
    const found = findSlugCollisions(dataset, {
      labelOf: row => `"${(row as { name: string }).name}"`
    })
    expect(found[0]?.message).toBe(
      'rows [0] "Ash Warden", [1] "Ash  Warden" share the slug "ash-warden"'
    )
  })

  test('findBrokenLinks names each target that is missing', () => {
    const rules = [
      {
        from: 'wardens',
        to: 'lanterns',
        slugs: (row: unknown) => (row as { lanterns: string[] }).lanterns
      }
    ]
    const found = findBrokenLinks(dataset, rules)
    expect(found.map(d => d.message)).toEqual([
      'wardens/ash-warden -> lanterns/ghost-lantern: no such entry'
    ])
    expect(findBrokenLinks(dataset, [{ ...rules[0], to: 'nowhere' } as never])[0]?.message).toBe(
      'no collection "nowhere"'
    )
    expect(findBrokenLinks(dataset, [{ ...rules[0], from: 'wardenz' } as never])[0]?.message).toBe(
      'no collection "wardenz"'
    )
    expect(findBrokenLinks(dataset, [{ ...rules[0], to: 'constructor' } as never])).toHaveLength(1)
  })

  test('findSelfCitations reads both citation styles', () => {
    const found = findSelfCitations({
      a: [
        { source: { book: 'Core', page: 4 }, additionalSources: [{ book: 'Core', page: 4 }] },
        { source: 'Core', page: 4, additionalSources: [{ source: 'Core', page: 5 }] },
        { source: 'Core', page: 4, additionalSources: [{ source: 'Core', page: 4 }] }
      ]
    })
    expect(found.map(d => d.path)).toEqual(['[0].additionalSources[0]', '[2].additionalSources[0]'])
  })

  test('findDuplicateKeys finds keys written twice, with lines', () => {
    const text =
      '[\n  {\n    "page": 4,\n    "name": "Wick \\"x\\"",\n    "page": 5,\n    "list": [{ "a": 1, "a": 2 }]\n  }\n]'
    const found = findDuplicateKeys(text, 'rules.json')
    expect(found.map(d => [d.path, d.message])).toEqual([
      ['[0].list[0]', '"a" is written 2 times (lines 6, 6); only the last is read'],
      ['[0]', '"page" is written 2 times (lines 3, 5); only the last is read']
    ])
    expect(findDuplicateKeys('{"a": {"b": 1}, "c": {"b": 2}}', 'x.json')).toEqual([])
  })

  test('selectChecks, groupByCheck and formatDiagnostics', () => {
    const checks = [{ id: 'ids' }, { id: 'slugs' }]
    expect(selectChecks(checks, [])).toEqual(checks)
    expect(selectChecks(checks, ['--only=slugs'])).toEqual([{ id: 'slugs' }])
    expect(() => selectChecks(checks, ['--only=nope'])).toThrow('unknown check')
    expect(() => selectChecks(checks, ['--only='])).toThrow('names no check')
    const diagnostics = [
      { check: 'ids', file: 'a', path: '[0]', message: 'one' },
      { check: 'slugs', file: 'a', path: '', message: 'two' },
      { check: 'ids', file: 'b', path: '[1]', message: 'three' }
    ]
    expect([...groupByCheck(diagnostics).keys()]).toEqual(['ids', 'slugs'])
    expect(formatDiagnostics(diagnostics)).toBe(
      '✗ ids (2)\n  a [0]: one\n  b [1]: three\n✗ slugs (1)\n  a: two'
    )
  })

  test('validateCollections takes any Standard Schema', async () => {
    const named: StandardSchemaV1 = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: value =>
          typeof (value as { name?: unknown }).name === 'string'
            ? { value }
            : { issues: [{ message: 'name is required', path: [{ key: 'name' }] }] }
      }
    }
    const found = await validateCollections(
      { wardens: [{ name: 'A' }, {}], extra: [] },
      { wardens: named, missing: named }
    )
    expect(found.map(d => `${d.file}${d.path}: ${d.message}`)).toEqual([
      'extra: no schema for this collection',
      'wardens[1].name: name is required',
      'missing: no data for this schema'
    ])
  })
})
