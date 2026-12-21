import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  collapseSpace,
  extractRules,
  extractTargets,
  manifestTargets,
  unlistedTarget,
  findExtractDir,
  findHits,
  joinBrokenHyphens,
  fold,
  formatHit,
  joinWraps,
  pickLatest,
  runFind,
  snippets,
  splitPages,
  termPattern,
  withPageMarkers
} from '../src/index'

// An invented game, "Lantern Hollow": no real rules text anywhere in these tests.
const CORE = [
  '<!-- page 1 -->',
  'Lantern Hollow',
  '<!-- page 2 -->',
  'When a Wick runs dry, the keeper rolls the Ember Die. On a',
  'six the flame catches and the Wick is re-',
  'lit for one scene.',
  '<!-- page 3 -->',
  'Ember Dice are kept by the keeper.'
].join('\n')

describe('fold', () => {
  test('folds typography to plain forms', () => {
    expect(fold('“Wick’s” — ﬁre… H₂O ×')).toBe('"Wick\'s" - fire... H2O x')
  })
  test('drops soft hyphens and folds odd spaces', () => {
    expect(fold('Em­ber Die')).toBe('Ember Die')
  })
  test('joinWraps joins a split word and keeps a compound', () => {
    expect(joinWraps('re-\nlit the Wick-\nKeeper')).toBe('relit the Wick-Keeper')
  })
  test('joinWraps keeps a dash at a line end between two words', () => {
    expect(joinWraps('the flame\u2014\nand the wick')).toBe('the flame- and the wick')
    expect(joinWraps('kin\u00ad\ndling')).toBe('kindling')
    expect(joinWraps('the flame -\nand')).toBe('the flame - and')
    expect(joinWraps('long-\n\nrange')).toBe('long- range')
    expect(joinWraps('re-\r\nlit')).toBe('relit')
    expect(joinWraps('caf\u00e9-\nterie two\u2011handed')).toBe('caf\u00e9terie two-handed')
  })
  test('collapseSpace', () => {
    expect(collapseSpace('  a \n\t b ')).toBe('a b')
  })
})

describe('pages', () => {
  test('splitPages reads the markers', () => {
    const pages = splitPages(CORE)
    expect([...pages.keys()]).toEqual([1, 2, 3])
    expect(pages.get(3)?.trim()).toBe('Ember Dice are kept by the keeper.')
  })
  test('a text with no marker is page 1', () => {
    expect(splitPages('just errata')).toEqual(new Map([[1, 'just errata']]))
  })
  test('dropLines removes layout lines', () => {
    const pages = splitPages('<!-- page 4 -->\n12\nA line\nT3', { dropLines: /^\s*(\d+|T\d)\s*$/ })
    expect(pages.get(4)).toBe('\nA line')
  })
  test('a global dropLines pattern drops every match', () => {
    expect(splitPages('<!-- page 1 -->\n1\n2\n3\nA', { dropLines: /^\d+$/g }).get(1)).toBe('\nA')
  })
  test('text before the first marker is page 0; a repeated page adds to itself', () => {
    const pages = splitPages('Preface\n<!-- page 1 -->\na\n<!-- page 1 -->\nb')
    expect(pages.get(0)).toBe('Preface\n')
    expect(pages.get(1)).toBe('\na\n\n\nb')
  })
  test('CRLF line ends read as LF', () => {
    expect(splitPages('<!-- page 1 -->\r\na\r\nb').get(1)).toBe('\na\nb')
  })
  test('withPageMarkers numbers pdftotext pages', () => {
    expect(withPageMarkers('one\n\ftwo  \n\f')).toBe('<!-- page 1 -->\none\n\n<!-- page 2 -->\ntwo')
  })
})

describe('search', () => {
  test('termPattern matches by word-start prefix across spaces', () => {
    const pattern = termPattern('ember  di')
    expect('the Ember Die'.match(pattern)).toEqual(['Ember Di'])
    expect('remember dice'.match(termPattern('ember'))).toBeNull()
  })
  test('termPattern anchors at a word start in any script', () => {
    expect('\u00dcber'.match(termPattern('ber'))).toBeNull()
    expect('x\u00e9lan \u00e9lan'.match(termPattern('\u00e9lan'))).toEqual(['\u00e9lan'])
  })
  test('termPattern refuses a term that folds to nothing', () => {
    expect(() => termPattern('\u00ad')).toThrow(RangeError)
  })
  test('snippets accepts a pattern without the g flag', () => {
    expect(snippets('a b', /a/i)).toEqual(['a b'])
  })
  test('termPattern escapes regex characters', () => {
    expect('cost (2)'.match(termPattern('(2)'))).toEqual(['(2)'])
  })
  test('snippets merge overlapping hits and mark cuts', () => {
    const text = 'a b c Wick d e Wick f g h i j k l m'
    expect(snippets(text, termPattern('wick'), 4)).toEqual(['…b c Wick d e Wick f g…'])
  })
  test('findHits cites book and page, across a line-end hyphen', () => {
    const hits = findHits([{ label: 'Core', text: CORE }], 'relit')
    expect(hits.map(formatHit)).toEqual([
      'Core p.2: When a Wick runs dry, the keeper rolls the Ember Die. On a six the flame catches and the Wick is relit for one scene.'
    ])
  })
  test('findHits rejoins a word split across a blank line, and skips text before the first page', () => {
    const text = 'front keeper\n<!-- page 4 -->\nthe keeper compen-\n\nsates; Wick-\n\nKeeper'
    expect(findHits([{ label: 'Core', text }], 'compensates').map(formatHit)).toEqual([
      'Core p.4: the keeper compensates; Wick-Keeper'
    ])
    expect(findHits([{ label: 'Core', text }], 'keeper').map(hit => hit.page)).toEqual([4])
    expect(joinBrokenHyphens('end-\n\n<!-- page 2 -->')).toBe('end-\n\n<!-- page 2 -->')
    expect(joinBrokenHyphens('compen-\r\n\r\nsates')).toBe('compensates')
    expect(joinBrokenHyphens('---\n\nNext rule')).toBe('---\n\nNext rule')
  })
  test('findHits finds every page', () => {
    expect(findHits([{ label: 'Core', text: CORE }], 'ember di').map(hit => hit.page)).toEqual([
      2, 3
    ])
  })
})

describe('books', () => {
  test('pickLatest takes the newest edition by numeric collation', () => {
    const core = { id: 'Core', file: /^lantern hollow core/i }
    const zine = { id: 'Zine', file: /^moth zine/i }
    const picked = pickLatest(
      [core, zine],
      ['Lantern Hollow Core 2.9.txt', 'Lantern Hollow Core 2.10.txt', 'notes.txt']
    )
    expect(picked.get(core)).toBe('Lantern Hollow Core 2.10.txt')
    expect(picked.has(zine)).toBe(false)
  })
  test('pickLatest ranks a numbered edition above an unnumbered file', () => {
    const core = { id: 'Core', file: /^core( \d|\.txt)/i }
    expect(pickLatest([core], ['Core.txt', 'Core 2.10.txt']).get(core)).toBe('Core 2.10.txt')
    expect(pickLatest([core], ['Core 2.0.txt', 'Core 2.0a.txt']).get(core)).toBe('Core 2.0a.txt')
    expect(pickLatest([core], ['Core 2.0a (2024).txt', 'Core 2.1 (2023).txt']).get(core)).toBe(
      'Core 2.1 (2023).txt'
    )
    expect(pickLatest([core], ['Core (2023).txt', 'Core 2.0.txt']).get(core)).toBe('Core 2.0.txt')
    expect(pickLatest([core], ['Core 2.9', 'Core 2.10']).get(core)).toBe('Core 2.10')
    expect(pickLatest([core], ['Core 2.0.txt', 'Core 3d6 Edition 1.txt']).get(core)).toBe(
      'Core 2.0.txt'
    )
  })
  test('pickLatest reads underscore names and ignores a global flag', () => {
    const srd = { id: 'SRD', file: /^LH_SRD/gi }
    const files = ['LH_SRD_2_2026_08_25.txt', 'LH_SRD_3_2027_01_10.txt']
    expect(pickLatest([srd], files).get(srd)).toBe('LH_SRD_3_2027_01_10.txt')
  })
})

describe('extract dir and CLI', () => {
  const root = mkdtempSync(join(tmpdir(), 'kithtown-rules-'))
  const repo = join(root, 'site')
  const sibling = join(root, 'lantern-rules', 'extracted')
  mkdirSync(repo, { recursive: true })
  mkdirSync(join(sibling, 'raw'), { recursive: true })
  writeFileSync(join(sibling, 'Lantern Hollow Core.txt'), CORE)
  writeFileSync(join(sibling, 'raw', 'Lantern Hollow Core.txt'), CORE)

  test('findExtractDir prefers the env, then finds a sibling rules repo', () => {
    expect(findExtractDir({ repoRoot: repo, rulesRepo: 'lantern-rules', env: {} })).toBe(sibling)
    expect(
      findExtractDir({
        repoRoot: repo,
        rulesRepo: 'lantern-rules',
        env: { RULES_EXTRACT_DIR: '/typo' }
      })
    ).toBe('/typo')
    expect(findExtractDir({ repoRoot: repo, env: {} })).toBeUndefined()
  })

  test('runFind prints hits and a summary', () => {
    const lines: string[] = []
    const code = runFind(['ember', 'di', `--dir=${sibling}`, '--limit=1'], {
      log: l => lines.push(l)
    })
    expect(code).toBe(0)
    expect(lines[0]).toStartWith('Lantern Hollow Core p.2: ')
    expect(lines[1]).toContain('2 passages with "ember di" in 1 text')
    expect(lines[1]).toContain('Showing 1')
  })

  test('runFind finds a sibling rules repo by name', () => {
    const lines: string[] = []
    const cwd = process.cwd()
    process.chdir(repo)
    try {
      expect(
        runFind(['keeper', '--rules-repo=lantern-rules'], {
          env: { RULES_EXTRACT_DIR: '/elsewhere' },
          log: l => lines.push(l)
        })
      ).toBe(0)
    } finally {
      process.chdir(cwd)
    }
    expect(lines[0]).toStartWith('Lantern Hollow Core p.2: ')
  })

  test('runFind searches nested folders, and the raw layer only with --raw', () => {
    const nested = join(root, 'nested')
    mkdirSync(join(nested, 'srd'), { recursive: true })
    mkdirSync(join(nested, 'raw', 'srd'), { recursive: true })
    writeFileSync(join(nested, 'srd', 'LH_SRD_1.txt'), CORE)
    writeFileSync(join(nested, 'raw', 'srd', 'LH_SRD_1.txt'), CORE)
    const flow: string[] = []
    runFind(['keeper'], { dir: nested, log: l => flow.push(l) })
    expect(flow[0]).toStartWith('srd/LH_SRD_1 p.2: ')
    expect(flow.at(-1)).toContain('in 1 text ')
    const raw: string[] = []
    runFind(['keeper', '--raw'], { dir: nested, log: l => raw.push(l) })
    expect(raw.at(-1)).toContain('in 1 text ')
  })

  test('runFind --raw reads the raw layer, and a text without one as it is', () => {
    const dir = join(root, 'layers')
    mkdirSync(join(dir, 'raw'), { recursive: true })
    writeFileSync(join(dir, 'Core.txt'), '<!-- page 1 -->\nflow keeper')
    writeFileSync(join(dir, 'raw', 'Core.txt'), '<!-- page 1 -->\nraw keeper')
    writeFileSync(join(dir, 'Errata.txt'), 'errata keeper')
    writeFileSync(join(dir, 'raw', 'Stat.txt'), 'stat keeper')
    const lines: string[] = []
    runFind(['keeper', '--raw'], { dir, log: l => lines.push(l) })
    expect(lines.slice(0, 3)).toEqual([
      'Core p.1: raw keeper',
      'Errata p.1: errata keeper',
      'Stat p.1: stat keeper'
    ])
    const flow: string[] = []
    runFind(['keeper'], { dir, log: l => flow.push(l) })
    expect(flow.at(-1)).toContain('2 passages')
    const given: [string, boolean][] = []
    runFind(['keeper', '--raw'], {
      dir,
      texts: (layer, asked) => {
        given.push([layer, asked.raw])
        return []
      },
      log: () => {}
    })
    expect(given).toEqual([[join(dir, 'raw'), true]])
    const errors: string[] = []
    const noRaw = join(root, 'editions-none')
    mkdirSync(noRaw, { recursive: true })
    expect(
      runFind(['k', '--raw'], { dir: noRaw, texts: () => [], error: e => errors.push(e) })
    ).toBe(1)
    expect(errors).toEqual([`No rules extract at ${join(noRaw, 'raw')}.`])
    expect(lines.at(-1)).toContain('(raw layer, ')
  })

  test('runFind --only narrows to the texts whose path matches; --all lifts it', () => {
    const dir = join(root, 'editions')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'Core 1.0.txt'), '<!-- page 1 -->\nold keeper')
    writeFileSync(join(dir, 'Core 2.0.txt'), '<!-- page 1 -->\nnew keeper')
    writeFileSync(join(dir, 'Errata.txt'), 'errata keeper')
    const only: string[] = []
    runFind(['keeper', '--only=2\\.0|errata'], { dir, log: l => only.push(l) })
    expect(only.slice(0, 2)).toEqual(['Core 2.0 p.1: new keeper', 'Errata p.1: errata keeper'])
    expect(only.at(-1)).toContain('--all searches every text')
    const all: string[] = []
    runFind(['keeper', '--only=2\\.0', '--all'], { dir, log: l => all.push(l) })
    expect(all.at(-1)).toContain('3 passages')
    const errors: string[] = []
    expect(runFind(['keeper', '--only=('], { dir, error: e => errors.push(e) })).toBe(2)
    expect(runFind(['keeper', '--only='], { dir, error: e => errors.push(e) })).toBe(2)
  })

  test('runFind rejects a bad flag or no term', () => {
    const errors: string[] = []
    expect(runFind(['--nope'], { dir: sibling, error: e => errors.push(e) })).toBe(2)
    expect(runFind(['x', '--bogus'], { dir: sibling, error: e => errors.push(e) })).toBe(2)
    expect(errors[0]).toStartWith('Usage')
    expect(runFind(['x'], { dir: join(root, 'missing'), error: e => errors.push(e) })).toBe(1)
    expect(errors.at(-1)).toStartWith('No rules extract at')
    const file = join(sibling, 'Lantern Hollow Core.txt')
    expect(runFind(['x', `--dir=${file}`], { error: e => errors.push(e) })).toBe(1)
    expect(runFind(['\u00ad'], { dir: sibling, error: e => errors.push(e) })).toBe(2)
    expect(runFind(['x', '--dir='], { error: e => errors.push(e) })).toBe(2)
    expect(runFind(['x', '--limit='], { dir: sibling, error: e => errors.push(e) })).toBe(2)
    expect(runFind(['x', '--rules-repo='], { error: e => errors.push(e) })).toBe(2)
    expect(runFind(['x', '--limit= '], { dir: sibling, error: e => errors.push(e) })).toBe(2)
  })
})

describe('manifest extraction', () => {
  test('manifestTargets takes each listed PDF, with its raw path when the manifest names any', () => {
    const files = [
      { path: 'Book 2.pdf', text: 'extracted/Book 2.txt', raw: 'extracted/raw/Book 2.txt' },
      { path: 'old/Book 1.pdf', text: 'old/extracted/Book 1.txt', raw: null, current: false },
      { path: 'maps/Map.pdf', text: null },
      { path: 'extracted/Errata.txt', text: 'extracted/Errata.txt' }
    ]
    expect(manifestTargets({ files })).toEqual([
      { pdf: 'Book 2.pdf', text: 'extracted/Book 2.txt', raw: 'extracted/raw/Book 2.txt' },
      { pdf: 'old/Book 1.pdf', text: 'old/extracted/Book 1.txt', raw: undefined, optional: true }
    ])
  })

  test('manifestTargets derives raw paths when the manifest names none', () => {
    expect(
      manifestTargets({
        files: [
          { path: 'srd/Core.pdf', text: 'extracted/srd/Core.txt', raw: null },
          { path: 'old/Core.pdf', text: 'old/extracted/Core.txt' },
          { path: 'x/Notes.pdf', text: 'x/unextracted/Notes.txt' }
        ]
      })
    ).toEqual([
      { pdf: 'srd/Core.pdf', text: 'extracted/srd/Core.txt', raw: 'extracted/raw/srd/Core.txt' },
      { pdf: 'old/Core.pdf', text: 'old/extracted/Core.txt', raw: 'old/extracted/raw/Core.txt' },
      { pdf: 'x/Notes.pdf', text: 'x/unextracted/Notes.txt', raw: undefined }
    ])
  })

  test('unlistedTarget puts a new PDF beside its listed neighbours', () => {
    const files = [
      { path: 'Book 2.pdf', text: 'extracted/Book 2.txt', raw: 'extracted/raw/Book 2.txt' },
      { path: 'superseded/Book 1.pdf', text: 'superseded/extracted/Book 1.txt', raw: null }
    ]
    expect(unlistedTarget('Book 3.pdf', { files })).toEqual({
      pdf: 'Book 3.pdf',
      text: 'extracted/Book 3.txt',
      raw: 'extracted/raw/Book 3.txt'
    })
    expect(unlistedTarget('superseded/Book 2.pdf', { files })).toEqual({
      pdf: 'superseded/Book 2.pdf',
      text: 'superseded/extracted/Book 2.txt',
      raw: undefined
    })
    expect(
      unlistedTarget('maps/New.pdf', { files: [...files, { path: 'maps/Old.pdf', text: null }] })
    ).toBeUndefined()
    expect(unlistedTarget('tools/fixture.pdf', { files })).toBeUndefined()
  })

  test('extractTargets refuses a listed PDF that is not there', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kithtown-extract-'))
    expect(() => extractTargets(dir, [{ pdf: 'Gone.pdf', text: 'extracted/Gone.txt' }])).toThrow(
      'Gone.pdf missing: pull the PDFs first'
    )
    writeFileSync(join(dir, 'A.pdf'), '')
    expect(() =>
      extractTargets(dir, [
        { pdf: 'A.pdf', text: 'extracted/A.txt', raw: 'extracted/B.txt' },
        { pdf: 'A.pdf', text: 'extracted/B.txt' }
      ])
    ).toThrow('A.pdf (flow) and A.pdf (raw) would both write extracted/B.txt')
    expect(() => extractTargets(dir, [])).toThrow('Nothing to extract')
    expect(() =>
      extractTargets(dir, [{ pdf: 'Old.pdf', text: 'old/Old.txt', optional: true }])
    ).toThrow('No listed PDF is in')
    expect(() =>
      extractTargets(dir, [{ pdf: 'E.pdf', text: 'extracted/Errata.txt', optional: true }], {
        reserved: ['extracted/Errata.txt']
      })
    ).toThrow('E.pdf (flow) and a file the manifest lists would both write extracted/Errata.txt')
    expect(() =>
      extractTargets(dir, [{ pdf: 'E.pdf', text: 'extracted/', optional: true }])
    ).toThrow('is not a .txt path')
    expect(() => extractTargets(dir, [{ pdf: '../Out.pdf', text: 'x.txt' }])).toThrow(
      'is not a path inside the rules repo'
    )
  })

  test('extractRules reads the manifest and refuses a bad one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kithtown-extract-'))
    mkdirSync(join(dir, 'extracted'))
    writeFileSync(join(dir, 'extracted/Errata.txt'), 'kept')
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify({ files: [{ path: 'Gone.pdf', text: 'extracted/Gone.txt' }] })
    )
    expect(() => extractRules(dir, () => {}, { manifest: true })).toThrow('No listed PDF is in')
    expect(() => extractRules(dir)).toThrow('has a manifest.json: extract with --manifest')
    writeFileSync(join(dir, 'manifest.json'), '{}')
    expect(() => extractRules(dir, () => {}, { manifest: true })).toThrow('has no "files" list')
    writeFileSync(join(dir, 'manifest.json'), 'null')
    expect(() => extractRules(dir, () => {}, { manifest: true })).toThrow('has no "files" list')
    writeFileSync(join(dir, 'manifest.json'), '{"files":[{"text":"x"}]}')
    expect(() => extractRules(dir, () => {}, { manifest: true })).toThrow('files[0] needs a "path"')
    writeFileSync(join(dir, 'manifest.json'), '{"files":[{"path":"A.pdf","text":"a","raw":""}]}')
    expect(() => extractRules(dir, () => {}, { manifest: true })).toThrow(
      'files[0] "raw" must be a path or null'
    )
    writeFileSync(join(dir, 'manifest.json'), '{"files":[{"path":"A.pdf","current":"false"}]}')
    expect(() => extractRules(dir, () => {}, { manifest: true })).toThrow(
      '"current" must be true or false'
    )
    writeFileSync(join(dir, 'manifest.json'), '{"files":')
    expect(() => extractRules(dir, () => {}, { manifest: true })).toThrow('is not valid JSON')
  })
})
