import { describe, expect, test } from 'bun:test'
import { cspDirective, cspProblems, wiringProblems, wranglerProblems } from '../src/error-wiring'

describe('wranglerProblems', () => {
  test('a Worker with logs, Issues, traces and source maps on has none', () => {
    expect(
      wranglerProblems('apps/web', {
        observability: { enabled: true, issues: { enabled: true }, traces: { enabled: true } },
        upload_source_maps: true
      })
    ).toEqual([])
  })

  test('names each missing setting', () => {
    const problems = wranglerProblems('apps/web', {}, { traces: true })
    expect(problems).toHaveLength(4)
    expect(problems.join('\n')).toContain('observability.issues')
    expect(problems.join('\n')).toContain('observability.traces')
    expect(problems.join('\n')).toContain('upload_source_maps')
  })

  test('traces are checked only when asked for', () => {
    expect(
      wranglerProblems(
        'apps/web',
        { observability: { enabled: true, issues: { enabled: true } }, upload_source_maps: true },
        {}
      )
    ).toEqual([])
  })
})

const GOOD = `/*
  # comment lines are skipped
  Content-Security-Policy: default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com
`

describe('cspProblems', () => {
  test('reads a directive', () => {
    expect(
      cspDirective("default-src 'self'; connect-src 'self' https://a.test", 'connect-src')
    ).toEqual(["'self'", 'https://a.test'])
    expect(cspDirective("img-src 'self'", 'connect-src')).toBeNull()
  })

  test('directive names are case-insensitive, and a fetch directive falls back to default-src', () => {
    expect(cspDirective("Connect-Src 'self'", 'connect-src')).toEqual(["'self'"])
    expect(cspDirective("default-src 'self'", 'connect-src')).toEqual(["'self'"])
  })

  test('a lower-case header with only default-src passes', () => {
    const headers =
      "content-security-policy: default-src 'self' https://static.cloudflareinsights.com https://cloudflareinsights.com"
    expect(cspProblems('_headers', headers)).toEqual([])
  })

  test('a script-src-elem that leaves the beacon out is caught', () => {
    const headers = GOOD.replace('connect-src', "script-src-elem 'self'; connect-src")
    expect(cspProblems('_headers', headers)).toEqual([
      '_headers: CSP script-src-elem does not allow https://static.cloudflareinsights.com, so Web Analytics records nothing'
    ])
  })

  test('every policy in the file is checked, not only the first', () => {
    const headers = `${GOOD}\n/app/*\n  Content-Security-Policy: connect-src https://a.test`
    expect(cspProblems('_headers', headers)).toContain(
      "_headers: CSP connect-src does not allow 'self', so error reports are blocked"
    )
  })

  test('a policy that admits reports and Web Analytics passes', () => {
    expect(cspProblems('public/_headers', GOOD)).toEqual([])
  })

  test('a connect-src without self blocks reports', () => {
    const headers = GOOD.replace("connect-src 'self'", 'connect-src')
    expect(cspProblems('public/_headers', headers)).toEqual([
      "public/_headers: CSP connect-src does not allow 'self', so error reports are blocked"
    ])
  })

  test('no connect-src at all is one problem', () => {
    expect(cspProblems('public/_headers', "Content-Security-Policy: img-src 'self'")).toEqual([
      'public/_headers: a Content-Security-Policy has no connect-src: error reports are unguarded'
    ])
  })

  test('Web Analytics can be left out', () => {
    const headers = "Content-Security-Policy: connect-src 'self'"
    // script-src is unrestricted, so only connect-src's missing beacon origin is a problem.
    expect(cspProblems('public/_headers', headers)).toEqual([
      'public/_headers: CSP connect-src does not allow https://cloudflareinsights.com, so Web Analytics records nothing'
    ])
    expect(cspProblems('public/_headers', headers, { webAnalytics: false })).toEqual([])
  })

  test('a policy that restricts only frame-ancestors leaves the other in charge', () => {
    const headers = `${GOOD}\n/activity/*\n  Content-Security-Policy: frame-ancestors https://discord.com`
    expect(cspProblems('public/_headers', headers)).toEqual([])
  })

  test('a path whose only policy leaves connect-src out, with no /* policy over it, is unguarded', () => {
    const headers = [
      '/app/*',
      "  Content-Security-Policy: connect-src 'self' https://cloudflareinsights.com",
      '/activity/*',
      '  Content-Security-Policy: frame-ancestors https://discord.com'
    ].join('\n')
    expect(cspProblems('_headers', headers)).toEqual([
      '_headers: /activity/* gets no Content-Security-Policy with a connect-src: error reports there are unguarded'
    ])
  })

  test('a /* policy covers a narrower path, unless the path detaches it', () => {
    const base = [
      '/*',
      "  Content-Security-Policy: connect-src 'self' https://cloudflareinsights.com",
      '/activity/*'
    ]
    const frame = '  Content-Security-Policy: frame-ancestors https://discord.com'
    expect(cspProblems('_headers', [...base, frame].join('\n'))).toEqual([])
    expect(
      cspProblems('_headers', [...base, '  ! Content-Security-Policy', frame].join('\r\n'))
    ).toHaveLength(1)
  })

  test('a block that detaches the /* policy must guard reports itself', () => {
    const good = [
      '/*',
      "  Content-Security-Policy: connect-src 'self' https://cloudflareinsights.com"
    ]
    const own = "  Content-Security-Policy: connect-src 'self' https://cloudflareinsights.com"
    expect(
      cspProblems('_headers', [...good, '/app/*', '  ! Content-Security-Policy', own].join('\n'))
    ).toEqual([])
    expect(
      cspProblems('_headers', [...good, '/embed/*', '  ! Content-Security-Policy'].join('\n'))
    ).toEqual([
      '_headers: /embed/* gets no Content-Security-Policy with a connect-src (it detaches the /* one): error reports there are unguarded'
    ])
  })

  test('a block with no policy of its own is not a CSP block', () => {
    const headers = [
      '/index.html',
      "  Content-Security-Policy: connect-src 'self' https://cloudflareinsights.com",
      '/assets/*',
      '  Cache-Control: max-age=31536000'
    ].join('\n')
    expect(cspProblems('_headers', headers)).toEqual([])
  })

  test('comma-joined policies are read apart, and keywords ignore case', () => {
    const headers =
      "Content-Security-Policy: connect-src 'SELF' https://x.test/a,b https://cloudflareinsights.com,frame-ancestors https://discord.com"
    expect(cspProblems('_headers', headers)).toEqual([])
  })

  test('a commented-out policy does not count', () => {
    expect(cspProblems('_headers', "# Content-Security-Policy: connect-src 'self'")).toHaveLength(1)
  })
})

describe('wiringProblems', () => {
  const sources = {
    module: { path: 'src/lib/observability.ts', code: 'post(ERROR_REPORT_PATH)' },
    entries: [{ path: 'src/main.ts', code: 'initBrowserObservability()' }],
    worker: { path: 'src/worker.ts', code: 'return handleErrorReport(request, opts)' }
  }

  test('wired end to end, nothing to say', () => {
    expect(wiringProblems(sources)).toEqual([])
  })

  test('an entry that never calls init, a missing module and an unrouted Worker', () => {
    expect(
      wiringProblems({
        module: { path: 'src/lib/observability.ts', code: null },
        entries: [{ path: 'src/main.ts', code: 'start()' }],
        worker: { path: 'src/worker.ts', code: 'return new Response()' }
      })
    ).toEqual([
      'observability module missing at src/lib/observability.ts',
      'src/main.ts never calls initBrowserObservability()',
      'src/worker.ts never calls handleErrorReport(), so browser errors reach nothing'
    ])
  })

  test('an init name is matched literally', () => {
    const entries = [{ path: 'src/main.ts', code: 'observabilityXinit()' }]
    expect(wiringProblems({ ...sources, entries, initCall: 'observability.init' })).toHaveLength(1)
    const dotted = [{ path: 'src/main.ts', code: 'observability.init()' }]
    expect(wiringProblems({ ...sources, entries: dotted, initCall: 'observability.init' })).toEqual(
      []
    )
  })

  test('a site can name its own init', () => {
    const entries = [{ path: 'src/main.ts', code: 'startReporting()' }]
    expect(wiringProblems({ ...sources, entries, initCall: 'startReporting' })).toEqual([])
  })
})
