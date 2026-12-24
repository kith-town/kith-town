import { parseAbout } from '../src/about'
import { ABOUT_URL } from '../src/about'
import { describe, expect, test } from 'bun:test'
import { ABOUT_FALLBACK, loadAbout } from '@kithtown/core'

const MD =
  '# About Me\n\n[Pat](https://example.com/) makes games.\nThey like tea.\n\nA second paragraph.\n'

describe('parseAbout', () => {
  test('a heading, then paragraphs of text and link runs', () => {
    const about = parseAbout(MD)
    expect(about.heading).toBe('About Me')
    expect(about.paragraphs).toEqual([
      [
        { kind: 'link', text: 'Pat', href: 'https://example.com/' },
        { kind: 'text', text: ' makes games. They like tea.' }
      ],
      [{ kind: 'text', text: 'A second paragraph.' }]
    ])
    expect(about.source).toBe('live')
  })

  test('HTML, comments included, is not part of the shape', () => {
    expect(() => parseAbout(`<!-- note -->\n${MD}`)).toThrow()
    expect(() => parseAbout('# H\n\nText <b>bold</b>.')).toThrow()
  })

  test('anything but the shape throws', () => {
    expect(() => parseAbout('No heading\n\nText.')).toThrow()
    expect(() => parseAbout('# Only a heading')).toThrow()
    expect(() => parseAbout('# H\n\nSome *bold* text.')).toThrow()
    expect(() => parseAbout('# H\n\n- a list')).toThrow()
    expect(() => parseAbout('# H\n\n[insecure](http://example.com/)')).toThrow()
  })

  test("the kit's own copy keeps the shape", () => {
    const about = parseAbout(ABOUT_FALLBACK, 'fallback')
    expect(about.heading).toBe('About the Dev')
    expect(about.paragraphs[0]?.[0]).toEqual({
      kind: 'link',
      text: 'Jrvs',
      href: 'https://alxjrvs.com/'
    })
  })
})

describe('loadAbout', () => {
  test('reads ABOUT_URL and parses it', async () => {
    const seen: string[] = []
    const about = await loadAbout({
      fetch: async url => {
        seen.push(url)
        return new Response(MD)
      }
    })
    expect(seen).toEqual([ABOUT_URL])
    expect(about.heading).toBe('About Me')
    expect(about.source).toBe('live')
  })

  test('falls back, and warns, on a failed fetch, a bad status or a broken file', async () => {
    const answers = [
      async (): Promise<Response> => Promise.reject(new Error('offline')),
      async (): Promise<Response> => new Response('nope', { status: 404 }),
      async (): Promise<Response> => new Response('no heading')
    ]
    for (const fetch of answers) {
      const warnings: string[] = []
      const about = await loadAbout({ fetch, warn: m => warnings.push(m) })
      expect(about.source).toBe('fallback')
      expect(about.heading).toBe('About the Dev')
      expect(warnings).toHaveLength(1)
    }
  })
})
