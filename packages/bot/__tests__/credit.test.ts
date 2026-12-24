import { describe, expect, test } from 'bun:test'
import { botFooter, sourceField } from '../src/index'

describe('botFooter', () => {
  test('names the site that summoned the bot, then Rolls by RANDSUM', () => {
    expect(botFooter('salvageunion.io')).toBe(
      '[salvageunion.io](https://salvageunion.io) \\|\\| Rolls by [RANDSUM](https://randsum.dev)'
    )
  })

  test('takes the site URL too, showing only its domain', () => {
    expect(botFooter('https://duality.town/')).toBe(
      '[duality.town](https://duality.town) \\|\\| Rolls by [RANDSUM](https://randsum.dev)'
    )
  })

  test('reads as the plain footer once Discord draws the links', () => {
    const plain = botFooter('salvageunion.io')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\\(.)/g, '$1')
    expect(plain).toBe('salvageunion.io || Rolls by RANDSUM')
  })
})

describe('sourceField', () => {
  test('labels the citation as its own field', () => {
    expect(sourceField('Core Book p.12')).toBe('**Source** Core Book p.12')
  })
})

describe('@kithtown/bot/credit', () => {
  test('imports nothing, so web code and workerd can load it without Discord', async () => {
    const source = await Bun.file(new URL('../src/credit.ts', import.meta.url)).text()
    expect(source).not.toMatch(/^\s*import\s/m)
    expect(source).not.toMatch(/\bfrom\s+['"]/)
  })

  test('is published as its own entry', async () => {
    const pkg = await Bun.file(new URL('../package.json', import.meta.url)).json()
    expect(pkg.exports['./credit'].import.default).toBe('./dist/credit.js')
  })

  test('the built entry and every chunk it loads stay clear of Discord', async () => {
    const dist = new URL('../dist/', import.meta.url)
    const seen = new Set<string>()
    const visit = async (file: string): Promise<void> => {
      if (seen.has(file)) return
      seen.add(file)
      const code = await Bun.file(new URL(file, dist)).text()
      expect(code).not.toContain('@randsum/discord')
      for (const [, next] of code.matchAll(/from\s+"(\.[^"]+)"/g)) {
        if (next) await visit(new URL(next, new URL(file, dist)).href.slice(dist.href.length))
      }
    }
    await visit('credit.js')
    expect(seen.size).toBeGreaterThan(0)
  })

  test('serves the footer', async () => {
    const credit = await import('../src/credit')
    expect(credit.botFooter('salvageunion.io')).toContain('Rolls by [RANDSUM]')
    expect(credit.sourceField('Core p.1')).toBe('**Source** Core p.1')
  })
})
