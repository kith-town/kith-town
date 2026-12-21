import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeScriptHashes } from '../src/headers-file'
import {
  executableInlineScripts,
  inlineScriptsOf,
  scriptHash,
  withScriptHashes
} from '../src/headers'

describe('executableInlineScripts', () => {
  test('keeps inline scripts the CSP gates; drops loaded ones and data blocks', () => {
    const html = [
      '<script>run()</script>',
      '<script type="module">mod()</script>',
      '<script src="/a.js"></script>',
      '<script type="application/ld+json">{"@type":"Thing"}</script>',
      "<script type='application/json' id=x>{}</script>",
      '<script type="speculationrules">{"prefetch":[]}</script>',
      '<scripts>not a script</scripts>'
    ].join('')
    expect(executableInlineScripts(html)).toEqual(['run()', 'mod()', '{"prefetch":[]}'])
  })
})

describe('scriptHash', () => {
  test("is the CSP source of the body's UTF-8 SHA-256", () => {
    const digest = createHash('sha256').update('élan()', 'utf8').digest('base64')
    expect(scriptHash('élan()')).toBe(`'sha256-${digest}'`)
  })
})

describe('withScriptHashes', () => {
  const headers = [
    '/*',
    "  Content-Security-Policy: default-src 'self'; script-src 'self' https://cdn.example; object-src 'none'",
    '/embed/*',
    '  Content-Security-Policy: frame-ancestors *',
    ''
  ].join('\n')

  test("adds the hashes, sorted, to every policy's script-src and leaves the rest", () => {
    const text = withScriptHashes(headers, ["'sha256-b'", "'sha256-a'", "'sha256-b'"])
    expect(text).toContain(
      "script-src 'self' https://cdn.example 'sha256-a' 'sha256-b'; object-src 'none'"
    )
    expect(text).toContain('  Content-Security-Policy: frame-ancestors *\n')
  })

  test('hashes a report-only policy and a script-src that ends the line', () => {
    const text = withScriptHashes(
      "/*\n  Content-Security-Policy-Report-Only: script-src 'self'\n",
      ["'sha256-a'"]
    )
    expect(text).toBe("/*\n  Content-Security-Policy-Report-Only: script-src 'self' 'sha256-a'\n")
  })

  test('adds a hash only once, however often it runs', () => {
    const once = withScriptHashes(headers, ["'sha256-a'"])
    expect(withScriptHashes(once, ["'sha256-a'"])).toBe(once)
  })

  test('refuses a _headers with no script-src to add them to', () => {
    expect(() => withScriptHashes('/*\n  X-Frame-Options: DENY\n', [])).toThrow(/no .*script-src/)
    expect(() =>
      withScriptHashes("/*\n  Content-Security-Policy: script-src-elem 'self'\n", [])
    ).toThrow(/no .*script-src/)
  })

  test('names script-src exactly, and script-src-elem too, never script-src-attr', () => {
    const text = withScriptHashes(
      "/*\n  Content-Security-Policy: script-src-attr 'none'; script-src 'self'; script-src-elem 'self'\n",
      ["'sha256-a'"]
    )
    expect(text).toBe(
      "/*\n  Content-Security-Policy: script-src-attr 'none'; script-src 'self' 'sha256-a'; script-src-elem 'self' 'sha256-a'\n"
    )
  })

  test('refuses a policy that limits scripts with default-src alone', () => {
    expect(() =>
      withScriptHashes(
        "/*\n  Content-Security-Policy: default-src 'self'\n/a/*\n  Content-Security-Policy: script-src 'self'\n",
        []
      )
    ).toThrow('default-src alone')
  })

  test("refuses a script-src that keeps 'unsafe-inline', which hashes would switch off", () => {
    expect(() =>
      withScriptHashes("/*\n  Content-Security-Policy: script-src 'self' 'unsafe-inline'\n", [])
    ).toThrow("script-src keeps 'unsafe-inline'")
  })
})

describe('inlineScriptsOf', () => {
  test('counts distinct scripts across pages and refuses more than the cap', () => {
    const pages = ['<script>a()</script><script>b()</script>', '<script>a()</script>']
    expect(inlineScriptsOf(pages)).toEqual({ scripts: ['a()', 'b()'], problems: [] })
    expect(inlineScriptsOf(pages, 1).problems).toEqual([
      "2 distinct inline scripts (at most 1): load a page's own script by URL"
    ])
  })
})

describe('writeScriptHashes', () => {
  test("refuses a line over Cloudflare's 2,000 characters", async () => {
    const out = mkdtempSync(join(tmpdir(), 'kithtown-csp-'))
    writeFileSync(
      join(out, '_headers'),
      `/*\n  Content-Security-Policy: script-src 'self' ${'x'.repeat(1990)}\n`
    )
    writeFileSync(join(out, 'index.html'), '<script>a()</script>')
    const result = await writeScriptHashes(out, [''], { hashInlineScripts: true })
    expect(result.problems[0]).toContain("over Cloudflare's 2000")
    rmSync(out, { recursive: true, force: true })
  })
})
