import { slugify } from '../src/slug'
import { GameConfigError, isWebRules } from '../src/config'
import { isSource } from '../src/source'
import { describe, expect, test } from 'bun:test'
import { defineGame, entityPath, formatCitation, type GameConfig, isSlug } from '../src/index'

const game = {
  id: 'example-game',
  name: 'Example Game',
  site: 'https://example.test',
  books: { Core: { title: 'Core Book', edition: '1.0', pages: 200 } },
  editions: [
    { version: '1.0', books: ['Core'], date: '2025-01-01', errata: [] },
    { version: '1.1', books: ['Core'], date: '2026-01-01', errata: [] }
  ],
  licence: {
    name: 'Example Licence',
    url: 'https://example.test/licence',
    attribution: 'Includes material from the Example Game SRD.',
    notices: [],
    text: 'verbatim',
    commercial: true,
    excluded: []
  },
  rules: { repo: 'example/rules', extracted: 'extracted' }
} as const satisfies GameConfig

describe('source', () => {
  test('formats a citation', () => {
    expect(formatCitation({ book: 'SRD 2.0', page: 12 })).toBe('SRD 2.0 p.12')
  })
  test('recognises a source', () => {
    expect(isSource({ book: 'Core', page: 3 })).toBe(true)
    expect(isSource({ book: '', page: 3 })).toBe(false)
    expect(isSource({ book: 'Core', page: 0 })).toBe(false)
    expect(isSource({ book: 'Core', page: 1.5 })).toBe(false)
    expect(isSource(null)).toBe(false)
  })
})

describe('slugs', () => {
  test('slugify', () => {
    expect(slugify('Bard')).toBe('bard')
    expect(slugify("Hunter's Mark")).toBe('hunters-mark')
    expect(slugify('Salvage & Scrap')).toBe('salvage-and-scrap')
    expect(slugify('  Mk. II  ')).toBe('mk-ii')
    expect(slugify('Élan Vital')).toBe('elan-vital')
  })
  test('isSlug', () => {
    expect(isSlug('rules-of-thumb')).toBe(true)
    expect(isSlug('Rules')).toBe(false)
    expect(isSlug('a--b')).toBe(false)
    expect(isSlug('-a')).toBe(false)
  })
  test('entityPath', () => {
    expect(entityPath('classes', 'bard')).toBe('/classes/bard/')
    expect(() => entityPath('classes', 'Bard')).toThrow(TypeError)
  })
})

describe('game config', () => {
  test('accepts a valid config', () => {
    expect(defineGame(game)).toBe(game)
  })
  test('reports every problem at once', () => {
    const bad = {
      ...game,
      id: 'Not A Slug',
      editions: [
        { version: '2.0', books: ['Missing'], date: '2026-01-01', errata: [] },
        { version: '2.0', books: ['Core'], date: '2025-01-01', errata: [] }
      ]
    }
    try {
      defineGame(bad)
      throw new Error('expected a GameConfigError')
    } catch (error) {
      expect(error).toBeInstanceOf(GameConfigError)
      expect((error as GameConfigError).problems).toEqual([
        'id "Not A Slug" is not a slug',
        'edition 2.0 names unknown book "Missing"',
        'edition 2.0 is listed twice',
        'editions are not oldest first'
      ])
    }
  })
  test('takes a web SRD as its rules source', () => {
    const web = { ...game, rules: { web: 'https://srd.example.test' } }
    expect(defineGame(web)).toBe(web)
    expect(isWebRules(web.rules)).toBe(true)
    expect(isWebRules(game.rules)).toBe(false)
    expect(() => defineGame({ ...game, rules: { web: 'not a url' } })).toThrow(
      'rules.web "not a url" is not a URL'
    )
  })
})
