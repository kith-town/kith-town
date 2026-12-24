import {
  buildManifest,
  type ManifestConfig,
  manifestProblems,
  type OutlineItem,
  type PdfReader,
  parseOutline,
  tocMarkdown,
  writeManifest
} from '../src/manifest'
import { runManifest } from '../src/cli'
import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// An invented game, "Lantern Hollow": no real rules text anywhere in these tests.
const CONFIG: ManifestConfig = {
  about: 'Every file in lantern-rules.',
  areas: [
    {
      dir: '.',
      kind: 'book',
      text: 'extracted',
      raw: 'extracted/raw',
      toc: true,
      requires: ['text', 'raw']
    },
    {
      dir: 'superseded',
      kind: 'superseded',
      current: false,
      text: 'superseded/extracted',
      requires: ['text']
    },
    { dir: 'maps', kind: 'map' }
  ],
  transcripts: { 'extracted/Keeper Errata.txt': 'Corrections between printings' },
  edition: '\\b(\\d+\\.\\d+)$',
  extractHint: 'run the extractor'
}

const OUTLINE: OutlineItem[] = [
  { title: 'Wicks', page: 2, children: [{ title: 'Running dry', page: 3, children: [] }] }
]

/** A reader that never opens a PDF: every book has three pages and the outline above. */
const READER: PdfReader = { pages: () => 3, outline: () => OUTLINE }

const marked = (pages: number): string =>
  Array.from({ length: pages }, (_, i) => `<!-- page ${i + 1} -->\nText ${i + 1}`).join('\n')

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'lantern-rules-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  writeFileSync(join(root, 'manifest.config.json'), JSON.stringify(CONFIG))
  return root
}

const LANTERN = {
  'Lantern Hollow 1.2.pdf': 'pdf bytes',
  'extracted/Lantern Hollow 1.2.txt': marked(3),
  'extracted/raw/Lantern Hollow 1.2.txt': marked(3),
  'superseded/Lantern Hollow 1.1.pdf': 'older pdf bytes',
  'superseded/extracted/Lantern Hollow 1.1.txt': marked(3),
  'maps/Hollow.png': 'png bytes',
  'extracted/Keeper Errata.txt': 'errata'
}

describe('buildManifest', () => {
  test('lists each area in order, then the transcripts, with editions, layers and contents pages', () => {
    const root = repo(LANTERN)
    const { entries, tocs } = buildManifest(root, CONFIG, READER)
    expect(entries.map(entry => [entry.path, entry.kind, entry.current, entry.edition])).toEqual([
      ['Lantern Hollow 1.2.pdf', 'book', true, '1.2'],
      ['superseded/Lantern Hollow 1.1.pdf', 'superseded', false, '1.1'],
      ['maps/Hollow.png', 'map', true, undefined],
      ['extracted/Keeper Errata.txt', 'transcript', true, undefined]
    ])
    expect(entries[0]).toMatchObject({
      pages: 3,
      text: 'extracted/Lantern Hollow 1.2.txt',
      raw: 'extracted/raw/Lantern Hollow 1.2.txt',
      toc: 'extracted/toc/Lantern Hollow 1.2.md'
    })
    expect(entries[2]).not.toHaveProperty('pages')
    expect([...tocs.keys()]).toEqual(['extracted/toc/Lantern Hollow 1.2.md'])
  })

  test('adds a source file’s fields to the entry of the same path', () => {
    const root = repo(LANTERN)
    writeFileSync(
      join(root, 'sources.json'),
      JSON.stringify({
        files: [{ path: 'maps/Hollow.png', url: 'https://example.com/hollow.png', kind: 'poster' }]
      })
    )
    const { entries } = buildManifest(root, { ...CONFIG, sources: 'sources.json' }, READER)
    expect(entries[2]).toMatchObject({ kind: 'poster', url: 'https://example.com/hollow.png' })
  })

  test('keeps the committed entry and contents page of a binary that is not on disk', () => {
    const root = repo(LANTERN)
    writeManifest(root, CONFIG, buildManifest(root, CONFIG, READER))
    rmSync(join(root, 'Lantern Hollow 1.2.pdf'))
    const never: PdfReader = {
      pages: path => {
        if (path.endsWith('Lantern Hollow 1.2.pdf')) throw new Error('read a PDF that is not there')
        return 3
      },
      outline: () => OUTLINE
    }
    const built = buildManifest(root, CONFIG, never)
    expect(built.entries[0]?.path).toBe('Lantern Hollow 1.2.pdf')
    expect(manifestProblems(root, CONFIG, built)).toEqual([])
  })

  test('writes no contents page for an outline that only numbers pages', () => {
    const root = repo(LANTERN)
    const numbered: PdfReader = {
      pages: () => 3,
      outline: () => [{ title: 'Page 1', page: 1, children: [] }]
    }
    const { entries, tocs } = buildManifest(root, CONFIG, numbered)
    expect(entries[0]).not.toHaveProperty('toc')
    expect(tocs.size).toBe(0)
  })
})

describe('manifestProblems', () => {
  test('none once written', () => {
    const root = repo(LANTERN)
    writeManifest(root, CONFIG, buildManifest(root, CONFIG, READER))
    expect(manifestProblems(root, CONFIG, buildManifest(root, CONFIG, READER))).toEqual([])
  })

  test('names a missing layer, short page markers, an orphan text and contents page', () => {
    const root = repo({ ...LANTERN, 'extracted/raw/Lantern Hollow 1.2.txt': marked(2) })
    writeManifest(root, CONFIG, buildManifest(root, CONFIG, READER))
    rmSync(join(root, 'superseded/extracted/Lantern Hollow 1.1.txt'))
    writeFileSync(join(root, 'extracted/Stray.txt'), 'stray')
    writeFileSync(join(root, 'extracted/toc/Gone.md'), tocMarkdown('Gone', []))
    expect(manifestProblems(root, CONFIG, buildManifest(root, CONFIG, READER))).toEqual([
      'extracted/toc/Gone.md has no book behind it',
      "extracted/raw/Lantern Hollow 1.2.txt's page marker 3 is missing; its PDF has 3 pages",
      'superseded/extracted/Lantern Hollow 1.1.txt is missing (run the extractor)',
      "extracted/Stray.txt has no PDF behind it (a transcript goes in manifest.config.json's transcripts)"
    ])
  })

  test('drops the contents page a kept book lost, and names a missing transcript', () => {
    const root = repo(LANTERN)
    writeManifest(root, CONFIG, buildManifest(root, CONFIG, READER))
    rmSync(join(root, 'Lantern Hollow 1.2.pdf'))
    rmSync(join(root, 'extracted/toc/Lantern Hollow 1.2.md'))
    rmSync(join(root, 'extracted/Keeper Errata.txt'))
    const built = buildManifest(root, CONFIG, READER)
    expect(built.entries[0]).not.toHaveProperty('toc')
    expect(manifestProblems(root, CONFIG, built)).toEqual([
      'manifest.json is stale',
      'extracted/Keeper Errata.txt is missing (a transcript in manifest.config.json)'
    ])
  })
})

describe('a kept entry', () => {
  test('takes the config as it is now: kind, current, edition and sources', () => {
    const root = repo(LANTERN)
    writeManifest(root, CONFIG, buildManifest(root, CONFIG, READER))
    rmSync(join(root, 'maps/Hollow.png'))
    writeFileSync(
      join(root, 'sources.json'),
      JSON.stringify({
        files: [{ path: 'maps/Hollow.png', url: 'https://example.com/hollow.png' }]
      })
    )
    const changed: ManifestConfig = {
      ...CONFIG,
      areas: CONFIG.areas.map(area =>
        area.dir === 'maps' ? { ...area, kind: 'poster', current: false } : area
      ),
      sources: 'sources.json'
    }
    const map = buildManifest(root, changed, READER).entries.find(
      entry => entry.path === 'maps/Hollow.png'
    )
    expect(map).toMatchObject({
      kind: 'poster',
      current: false,
      url: 'https://example.com/hollow.png'
    })
  })

  test('stays when another area holds a different file of the same name', () => {
    const root = repo(LANTERN)
    writeManifest(root, CONFIG, buildManifest(root, CONFIG, READER))
    rmSync(join(root, 'Lantern Hollow 1.2.pdf'))
    writeFileSync(join(root, 'superseded/Lantern Hollow 1.2.pdf'), 'a different printing')
    const paths = buildManifest(root, CONFIG, READER).entries.map(entry => entry.path)
    expect(paths).toContain('Lantern Hollow 1.2.pdf')
  })

  test('goes when its binary moved to another area', () => {
    const root = repo(LANTERN)
    writeManifest(root, CONFIG, buildManifest(root, CONFIG, READER))
    rmSync(join(root, 'Lantern Hollow 1.2.pdf'))
    writeFileSync(join(root, 'superseded/Lantern Hollow 1.2.pdf'), 'pdf bytes')
    const paths = buildManifest(root, CONFIG, READER).entries.map(entry => entry.path)
    expect(paths).toContain('superseded/Lantern Hollow 1.2.pdf')
    expect(paths).not.toContain('Lantern Hollow 1.2.pdf')
  })
})

describe('removed and extra markers', () => {
  test('a removed binary leaves the manifest; markers past the last page are named', () => {
    const root = repo({ ...LANTERN, 'extracted/Lantern Hollow 1.2.txt': marked(5) })
    writeManifest(root, CONFIG, buildManifest(root, CONFIG, READER))
    rmSync(join(root, 'superseded/Lantern Hollow 1.1.pdf'))
    rmSync(join(root, 'superseded/extracted/Lantern Hollow 1.1.txt'))
    const config = { ...CONFIG, removed: ['superseded/Lantern Hollow 1.1.pdf'] }
    const built = buildManifest(root, config, READER)
    expect(built.entries.map(entry => entry.path)).not.toContain(
      'superseded/Lantern Hollow 1.1.pdf'
    )
    expect(manifestProblems(root, config, built)).toEqual([
      'manifest.json is stale',
      'extracted/Lantern Hollow 1.2.txt has 5 page markers; its PDF has 3 pages'
    ])
  })
})

describe('two books of one name', () => {
  test('sharing a contents page are named', () => {
    const both: ManifestConfig = {
      ...CONFIG,
      areas: [...CONFIG.areas, { dir: 'supplements', kind: 'book', toc: true }]
    }
    const root = repo({ ...LANTERN, 'supplements/Lantern Hollow 1.2.pdf': 'supplement bytes' })
    writeManifest(root, both, buildManifest(root, both, READER))
    expect(manifestProblems(root, both, buildManifest(root, both, READER))).toContain(
      'supplements/Lantern Hollow 1.2.pdf and Lantern Hollow 1.2.pdf both use extracted/toc/Lantern Hollow 1.2.md: rename one'
    )
  })
})

describe('writeManifest', () => {
  test('writes the about line and every entry, and removes contents pages no book has', () => {
    const root = repo({
      ...LANTERN,
      'extracted/toc/Gone.md': tocMarkdown('Gone', []),
      'extracted/toc/README.md': '# Notes'
    })
    writeManifest(root, CONFIG, buildManifest(root, CONFIG, READER))
    expect(existsSync(join(root, 'extracted/toc/README.md'))).toBe(true)
    const written = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
    expect(written.about).toBe(CONFIG.about)
    expect(written.files).toHaveLength(4)
    expect(existsSync(join(root, 'extracted/toc/Gone.md'))).toBe(false)
    expect(readFileSync(join(root, 'extracted/toc/Lantern Hollow 1.2.md'), 'utf8')).toBe(
      tocMarkdown('Lantern Hollow 1.2', OUTLINE)
    )
  })
})

describe('parseOutline and tocMarkdown', () => {
  test('nest pdftohtml’s outline and list it with pages', () => {
    const xml =
      '<outline><item page="2">Wicks &amp; Embers</item><outline><item page="3">Running dry</item></outline><item>Index</item></outline>'
    const items = parseOutline(xml)
    expect(items).toEqual([
      {
        title: 'Wicks & Embers',
        page: 2,
        children: [{ title: 'Running dry', page: 3, children: [] }]
      },
      { title: 'Index', page: undefined, children: [] }
    ])
    expect(tocMarkdown('Lantern Hollow', items).split('\n').slice(4, 7)).toEqual([
      '- Wicks & Embers p.2',
      '  - Running dry p.3',
      '- Index'
    ])
  })
})

describe('runManifest', () => {
  test('refuses unknown flags and a missing config', () => {
    const errors: string[] = []
    expect(
      runManifest(
        ['--fix'],
        () => {},
        line => errors.push(line)
      )
    ).toBe(2)
    const empty = mkdtempSync(join(tmpdir(), 'lantern-empty-'))
    expect(
      runManifest(
        [empty, '--check'],
        () => {},
        line => errors.push(line)
      )
    ).toBe(1)
    expect(errors.at(-1)).toContain('has no manifest.config.json')
  })
})
