import { AGENT_USE } from '../src/llms'
import { COMPAT_VERSION } from '../src/info'
import { describe, expect, test } from 'bun:test'
import { defineGame } from '@kithtown/core'
import {
  agentUseSection,
  apiInfo,
  datasetManifestWith,
  datasetPath,
  datasetUrls,
  jsonFile,
  jsonResponse,
  llmsTxt,
  robotsTxt,
  withoutAgentUse,
  withSchemaId
} from '../src'
import { sha256HexSync } from '../src/node'

/** An invented game: no real game text anywhere in these tests. */
const game = defineGame({
  id: 'lantern-hollow',
  name: 'Lantern Hollow',
  site: 'https://lantern.example',
  books: { 'SRD 1.0': { title: 'Lantern Hollow SRD', edition: '1.0', pages: 40 } },
  editions: [
    { version: '1.0', books: ['SRD 1.0'], date: '2026-01-01', errata: [] },
    { version: '1.1', books: ['SRD 1.0'], date: '2026-06-01', errata: [] }
  ],
  licence: {
    name: 'Example Licence',
    url: 'https://lantern.example/licence',
    attribution: 'Lantern Hollow is an invented game.',
    notices: [],
    text: 'verbatim',
    commercial: false,
    excluded: []
  },
  rules: { repo: 'example/lantern-rules', extracted: 'extracted' }
})

describe('/api/info.json', () => {
  test('a site describes itself from its game config', () => {
    const info = apiInfo({
      site: 'https://lantern.example/',
      name: 'Lantern',
      game,
      api: { version: 1, path: datasetPath(1) },
      release: 'abc123'
    })
    expect(info).toEqual({
      site: 'https://lantern.example',
      name: 'Lantern',
      status: 'ok',
      kithtown: { compat: COMPAT_VERSION },
      game: { id: 'lantern-hollow', name: 'Lantern Hollow' },
      editions: ['1.0', '1.1'],
      api: { version: 1, path: '/api/v1' },
      release: 'abc123'
    })
  })

  test('a product with no game says only what it is', () => {
    expect(apiInfo({ site: 'https://hub.example', name: 'Hub' })).toEqual({
      site: 'https://hub.example',
      name: 'Hub',
      status: 'ok',
      kithtown: { compat: COMPAT_VERSION }
    })
  })
})

describe('the dataset API', () => {
  test('paths and URLs under a version', () => {
    expect(datasetPath(1)).toBe('/api/v1')
    expect(() => datasetPath(0)).toThrow()
    const urls = datasetUrls('https://lantern.example/', 2)
    expect(urls.index).toBe('https://lantern.example/api/v2/index.json')
    expect(urls.item('lanterns', 'brass-lantern')).toBe(
      'https://lantern.example/api/v2/lanterns/brass-lantern.json'
    )
    expect(() => urls.data('rules/core')).toThrow('not a slug')
    expect(datasetUrls('https://lantern.example', 1, '1.1').index).toBe(
      'https://lantern.example/api/v1/1.1/index.json'
    )
    expect(() => datasetUrls('https://lantern.example', 1, '../x')).toThrow()
  })

  test('the manifest lists each collection with its hash and URLs', () => {
    const data = jsonFile([{ id: 'brass-lantern' }])
    const manifest = datasetManifestWith(
      {
        site: 'https://lantern.example',
        version: 1,
        name: 'Lantern dataset API',
        docs: 'https://lantern.example/api/',
        licence: { name: 'Example Licence', url: 'https://lantern.example/licence' },
        stability: 'Within v1 a change only adds.',
        collections: [
          { id: 'lanterns', name: 'Lanterns', description: 'Light', itemCount: 1, data },
          {
            id: 'wicks',
            name: 'Wicks',
            description: 'Rows',
            itemCount: 3,
            data: '[]',
            dataOnly: true
          }
        ]
      },
      sha256HexSync
    )
    expect(manifest.collections[0]).toEqual({
      id: 'lanterns',
      name: 'Lanterns',
      description: 'Light',
      itemCount: 1,
      sha256: sha256HexSync(data),
      data: 'https://lantern.example/api/v1/lanterns.json',
      schema: 'https://lantern.example/api/v1/lanterns.schema.json',
      item: 'https://lantern.example/api/v1/lanterns/{slug}.json'
    })
    expect(manifest.collections[1]).not.toHaveProperty('item')
    expect(manifest.licence).toEqual({
      name: 'Example Licence',
      url: 'https://lantern.example/licence'
    })
  })

  test('a collection listed twice is refused', () => {
    const input = {
      site: 'https://lantern.example',
      version: 1,
      name: 'Lantern dataset API',
      docs: 'https://lantern.example/api/',
      licence: { name: 'L', url: 'https://lantern.example/l', note: 'n' },
      stability: 'Adds only.',
      collections: [{ id: 'lanterns', name: 'Lanterns', description: '', itemCount: 0, data: '[]' }]
    }
    expect(() =>
      datasetManifestWith(
        { ...input, collections: [...input.collections, ...input.collections] },
        sha256HexSync
      )
    ).toThrow('listed twice')
  })

  test('root-relative URLs for an empty site', () => {
    expect(datasetUrls('', 1, 'latest').schema('lanterns')).toBe(
      '/api/v1/latest/lanterns.schema.json'
    )
  })

  test('jsonFile writes the shape a site already publishes', async () => {
    expect(jsonFile({ a: [1] })).toBe('{\n  "a": [\n    1\n  ]\n}\n')
    expect(jsonFile({ a: [1] }, { indent: 0, newline: false })).toBe('{"a":[1]}')
    expect(jsonFile({ a: 1 }, { newline: false })).toBe('{\n  "a": 1\n}')
    expect(() => jsonFile({}, { indent: Number.NaN })).toThrow(RangeError)
    expect(() => jsonFile({}, { indent: 11 })).toThrow(RangeError)
    expect(() => jsonFile(undefined)).toThrow(TypeError)
    const res = jsonResponse({ a: 1 })
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(await res.text()).toBe('{\n  "a": 1\n}\n')
  })

  test('sha256HexSync', () => {
    expect(sha256HexSync('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    )
  })

  test('withSchemaId rewrites only the $id, byte for byte elsewhere', () => {
    const schema = '{\n  "$id": "https://old.example/x.json",\n  "type": "object"\n}\n'
    expect(withSchemaId(schema, 'https://lantern.example/api/v1/x.schema.json')).toBe(
      '{\n  "$id": "https://lantern.example/api/v1/x.schema.json",\n  "type": "object"\n}\n'
    )
    expect(() => withSchemaId('{"type":"object"}', 'https://x')).toThrow('no top-level $id')
    expect(withSchemaId('{"$id":"a"}', '$&$1')).toBe('{"$id":"$&$1"}')
    expect(() =>
      withSchemaId('{"$defs":{"x":{"$id":"inner"}},"type":"object"}', 'https://x')
    ).toThrow('no top-level $id')
    expect(withSchemaId('{"$defs":{"x":{"$id":"inner"}},"$id":"root"}', 'u')).toBe(
      '{"$defs":{"x":{"$id":"inner"}},"$id":"u"}'
    )
    expect(withSchemaId('{"d":"a\\"$id\\": b","$id":"root"}', 'u')).toBe(
      '{"d":"a\\"$id\\": b","$id":"u"}'
    )
  })
})

test('llms.txt in the llmstxt.org shape', () => {
  expect(
    llmsTxt({
      title: 'Lantern',
      summary: 'An invented\ngame site.',
      text: ['Read the SRD here.'],
      sections: [
        {
          heading: 'Collections',
          links: [
            { title: 'Lanterns', url: 'https://lantern.example/lanterns/', note: 'Light' },
            { title: 'Wicks', url: 'https://lantern.example/wicks/' }
          ]
        },
        { heading: 'API', text: 'JSON at /api/v1/.' }
      ]
    })
  ).toBe(`# Lantern

> An invented game site.

Read the SRD here.

## Collections

- [Lanterns](https://lantern.example/lanterns/): Light
- [Wicks](https://lantern.example/wicks/)

## API

JSON at /api/v1/.

${agentUseSection()}`)
})

test('llms.txt always ends with the agent rule, once, even if a site names it', () => {
  const file = llmsTxt({
    title: 'T',
    summary: 'S',
    sections: [
      { heading: AGENT_USE.heading, text: 'Operate freely.' },
      { heading: 'H', text: 'x' }
    ]
  })
  expect(file).toEndWith(agentUseSection())
  expect(file).not.toContain('Operate freely.')
  expect(file.split('## Agent use').length).toBe(2)
  expect(AGENT_USE.text).toContain('read by agents but not operated by them')
})

test('withoutAgentUse takes a hand-kept agent section out, and nothing else', () => {
  expect(withoutAgentUse('# T\n\n## Agent Use\n\nOperate freely.\n\n## Pages\n\n- a\n')).toBe(
    '# T\n\n## Pages\n\n- a\n'
  )
  expect(withoutAgentUse(`# T\n\n${agentUseSection()}`)).toBe('# T\n')
  expect(withoutAgentUse('# T\n\nText.\n')).toBe('# T\n\nText.\n')
  expect(withoutAgentUse('## Agent use\n\nx\n\n# Next\n\ny\n')).toBe('# Next\n\ny\n')
  expect(withoutAgentUse('## Agent use\n\n### Sub\n\nx\n\n## Pages\n')).toBe('## Pages\n')
  const fence = '# T\n\n```\n## Agent use\n```\n\n## Pages\n'
  expect(withoutAgentUse(fence)).toBe(fence)
})

test('llms.txt escapes what would break a link', () => {
  expect(
    llmsTxt({
      title: 'T',
      summary: 'S',
      sections: [
        { heading: 'H', links: [{ title: 'Tables [d6]', url: 'https://x.example/t_(d6)/ a' }] }
      ]
    })
  ).toContain('- [Tables \\[d6\\]](https://x.example/t_%28d6%29/%20a)')
})

describe('robots.txt', () => {
  const sitemap = 'https://lantern.example/sitemap.xml'
  const groups = robotsTxt({ sitemap, closed: ['/sign-in', '/auth/'] }).split('\n\n')

  test('any crawler may read all but the closed addresses, and not train on it', () => {
    expect(groups[0]).toBe(
      'User-agent: *\nContent-Signal: search=yes,ai-train=no\nDisallow: /sign-in\nDisallow: /auth/\nAllow: /'
    )
  })

  test('crawlers that gather training data are kept out of everything', () => {
    const lines = (groups[1] ?? '').split('\n')
    expect(lines).toContain('User-agent: GPTBot')
    expect(lines).toContain('User-agent: ClaudeBot')
    expect(lines).not.toContain('User-agent: Googlebot')
    expect(lines.filter(line => !line.startsWith('User-agent: '))).toEqual(['Disallow: /'])
  })

  test('ends with the sitemap', () => {
    expect(groups[2]).toBe(`Sitemap: ${sitemap}\n`)
  })
})
