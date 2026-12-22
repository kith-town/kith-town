import { describe, expect, it, spyOn } from 'bun:test'
import { testDatabase } from '@kithtown/worker/d1/testing'
import {
  FEEDBACK_DEFAULTS,
  FEEDBACK_SQL,
  type FeedbackNote,
  feedbackDesk,
  feedbackPage
} from '@kithtown/worker/feedback'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 9, 25, 12)

const desk = feedbackDesk({
  repo: 'lantern/hollow',
  userAgent: 'lantern.example feedback',
  sources: { app: 'the site', bot: 'the bot (/lantern feedback)' }
})

const note = (over: Partial<FeedbackNote> = {}): FeedbackNote => ({
  sender: 'user:u-1',
  source: 'app',
  kind: 'report',
  text: 'The lantern page lists no wicks.',
  page: '/lanterns/brass/',
  ...over
})

/** A stand-in GitHub that numbers each issue upward from a hundred, or refuses every one. */
function github(ok = true) {
  const posted: {
    url: string
    ua: string
    body: { title: string; body: string; labels: string[] }
  }[] = []
  const fetchImpl = async (url: string, init?: RequestInit) => {
    posted.push({
      url,
      ua: new Headers(init?.headers).get('user-agent') ?? '',
      body: JSON.parse(String(init?.body))
    })
    return ok
      ? Response.json({ number: 99 + posted.length }, { status: 201 })
      : new Response('no', { status: 403 })
  }
  return { fetchImpl, posted }
}

const db = () => testDatabase({ sql: [FEEDBACK_SQL] })
const rows = (d: ReturnType<typeof db>) =>
  d.sqlite.query('select id, text, issue, attempts from feedback order by id').all()

describe('accept', () => {
  it('holds a note to its bounds and the daily limit per sender', async () => {
    const d = db()
    expect(await desk.accept(d, note({ text: '  too short ' }), NOW)).toBe('short')
    expect(await desk.accept(d, note({ text: 'x'.repeat(FEEDBACK_DEFAULTS.max + 1) }), NOW)).toBe(
      'long'
    )
    for (const i of Array.from({ length: FEEDBACK_DEFAULTS.dailyLimit }, (_, n) => n))
      expect(await desk.accept(d, note(), NOW + i)).toBeNull()
    expect(await desk.accept(d, note(), NOW + 10)).toBe('limit')
    expect(await desk.accept(d, note({ sender: 'discord:42', source: 'bot' }), NOW)).toBeNull()
    expect(await desk.accept(d, note(), NOW + DAY + 10)).toBeNull()
  })

  it('takes its bounds from the site', async () => {
    const strict = feedbackDesk({
      repo: 'a/b',
      userAgent: 'x',
      sources: {},
      min: 3,
      max: 5,
      dailyLimit: 1
    })
    const d = db()
    expect(await strict.accept(d, note({ text: 'abcdef' }), NOW)).toBe('long')
    expect(await strict.accept(d, note({ text: 'abc' }), NOW)).toBeNull()
    expect(await strict.accept(d, note({ text: 'abc' }), NOW)).toBe('limit')
  })
})

describe('sweep', () => {
  it('files each waiting note once, labelled, then drops its text', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    await desk.accept(d, note({ kind: 'suggestion', text: 'Add a brass theme please.' }), NOW)
    const gh = github()
    expect(await desk.sweep(d, 'token', gh.fetchImpl, NOW + 1)).toEqual({
      filed: 2,
      failed: 0,
      dropped: 0
    })
    expect(gh.posted.map(p => [p.url, p.ua, p.body.labels])).toEqual([
      [
        'https://api.github.com/repos/lantern/hollow/issues',
        'lantern.example feedback',
        ['feedback', 'bug']
      ],
      [
        'https://api.github.com/repos/lantern/hollow/issues',
        'lantern.example feedback',
        ['feedback', 'enhancement']
      ]
    ])
    expect(rows(d)).toEqual([
      { id: 1, text: null, issue: 100, attempts: 0 },
      { id: 2, text: null, issue: 101, attempts: 0 }
    ])
    await desk.sweep(d, 'token', gh.fetchImpl, NOW + 2)
    expect(gh.posted).toHaveLength(2)
  })

  it('without a token files nothing; a refusal counts an attempt and waits', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    const gh = github(false)
    expect((await desk.sweep(d, undefined, gh.fetchImpl, NOW)).filed).toBe(0)
    expect(gh.posted).toHaveLength(0)
    expect(await desk.sweep(d, 'token', gh.fetchImpl, NOW)).toMatchObject({ failed: 1 })
    expect(rows(d)).toEqual([
      { id: 1, text: 'The lantern page lists no wicks.', issue: null, attempts: 1 }
    ])
  })

  it('never files a note another sweep holds', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    d.sqlite.query('update feedback set filing_since = ?1').run(NOW)
    const gh = github()
    await desk.sweep(d, 'token', gh.fetchImpl, NOW + 60_000)
    expect(gh.posted).toHaveLength(0)
    await desk.sweep(d, 'token', gh.fetchImpl, NOW + 16 * 60_000)
    expect(gh.posted).toHaveLength(1)
  })

  it('deletes a filed row a day old and a note a week unfiled', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    await desk.sweep(d, 'token', github().fetchImpl, NOW)
    await desk.accept(d, note({ sender: 'user:u-2' }), NOW)
    expect((await desk.sweep(d, undefined, fetch, NOW + DAY + 1)).dropped).toBe(1)
    expect((await desk.sweep(d, undefined, fetch, NOW + 7 * DAY + 1)).dropped).toBe(1)
    expect(rows(d)).toEqual([])
  })

  it('reports why GitHub refuses, once a sweep, and any note deleted unfiled', async () => {
    const said = spyOn(console, 'error').mockImplementation(() => undefined)
    said.mockClear()
    try {
      const d = db()
      await desk.accept(d, note(), NOW)
      await desk.accept(d, note({ sender: 'user:u-2' }), NOW)
      await desk.sweep(d, 'token', github(false).fetchImpl, NOW)
      expect(said).toHaveBeenCalledTimes(1)
      expect(String(said.mock.calls[0]?.[0])).toContain('403')
      said.mockClear()
      expect(
        (await desk.sweep(d, 'token', github(false).fetchImpl, NOW + 7 * DAY + 1)).dropped
      ).toBe(2)
      expect(said).toHaveBeenCalledTimes(1)
      expect(said.mock.calls[0]?.[1]).toMatchObject({ step: 'feedback-dropped', notes: 2 })
      // Never the player's words.
      expect(JSON.stringify(said.mock.calls)).not.toContain('wicks')
      said.mockClear()
      await desk.accept(d, note(), NOW)
      await desk.sweep(d, 'token', github().fetchImpl, NOW)
      await desk.sweep(d, 'token', github().fetchImpl, NOW + DAY + 1)
      expect(said).not.toHaveBeenCalled()
    } finally {
      said.mockRestore()
    }
  })

  it("an account's going takes its notes", async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    await desk.accept(d, note({ sender: 'discord:42', source: 'bot' }), NOW)
    await desk.accept(d, note({ sender: 'user:u-2' }), NOW)
    await desk.dropOf(d, ['user:u-1', 'discord:42'])
    await desk.dropOf(d, [])
    expect(rows(d)).toHaveLength(1)
  })
})

describe('the issue', () => {
  it('quotes the note, defuses mentions and issue links, and names where it came from', () => {
    const issue = desk.issueFor({
      kind: 'suggestion',
      source: 'bot',
      text: `@someone see #12\n${'y'.repeat(80)}`,
      page: '/x/y/'
    })
    expect(issue.title).toBe('Suggestion: @someone see #12')
    expect(issue.body).toBe(
      `> @​someone see #​12\n> ${'y'.repeat(80)}\n\nSent from the bot (/lantern feedback).\n\nPage: \`/x/y/\``
    )
    expect(desk.issueFor({ ...note(), text: 'z'.repeat(80) }).title).toBe(
      `Report: ${'z'.repeat(69)}…`
    )
  })

  it('names a page only when it is a site path', () => {
    expect(feedbackPage('/build/')).toBe('/build/')
    expect(feedbackPage('/a b/')).toBeNull()
    expect(feedbackPage('https://x/')).toBeNull()
    expect(feedbackPage(undefined)).toBeNull()
  })
})

describe('what a sender cannot slip past', () => {
  it('notes sent at once still stop at the daily limit', async () => {
    const d = db()
    const all = await Promise.all(
      Array.from({ length: 10 }, (_, i) => desk.accept(d, note(), NOW + i))
    )
    expect(all.filter(r => r === null)).toHaveLength(FEEDBACK_DEFAULTS.dailyLimit)
  })

  it('a page that is not a site path is never stored or named', async () => {
    const d = db()
    await desk.accept(d, note({ page: '/x\n\n@team see #1' }), NOW)
    expect(d.sqlite.query('select page from feedback').all()).toEqual([{ page: null }])
    expect(desk.issueFor({ ...note(), page: '/x\n@team' }).body).not.toContain('Page:')
    expect(desk.issueFor({ ...note(), source: '__proto__' }).body).toContain('Sent from this site.')
  })

  it('an emoji at the cut is never split', () => {
    const title = desk.issueFor({
      ...note(),
      text: `${'a'.repeat(68)}🔥 broken and more words`
    }).title
    expect(title).toBe(`Report: ${'a'.repeat(68)}🔥…`)
  })
})

describe('a sweep GitHub answers oddly', () => {
  it('marks a note filed when GitHub took it but its answer is unreadable', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    const posted: string[] = []
    const odd = async (url: string) => {
      posted.push(url)
      return new Response('not json', { status: 201 })
    }
    expect((await desk.sweep(d, 'token', odd, NOW)).filed).toBe(1)
    await desk.sweep(d, 'token', odd, NOW + 16 * 60_000)
    expect(posted).toHaveLength(1)
    expect(rows(d)).toEqual([{ id: 1, text: null, issue: 0, attempts: 0 }])
  })

  it('tries notes that failed least first, so a refused one cannot block the rest', async () => {
    const d = db()
    await desk.accept(d, note({ text: 'refused forever, oldest' }), NOW)
    await desk.accept(d, note({ sender: 'user:u-2', text: 'a later note that files' }), NOW + 1)
    d.sqlite.query('update feedback set attempts = 5 where id = 1').run()
    const gh = github()
    await desk.sweep(d, 'token', gh.fetchImpl, NOW + 2)
    expect(gh.posted[0]?.body.body).toContain('a later note that files')
  })
})

describe('a database that will not mark a filed note', () => {
  it('files the rest of the batch, then says so', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    await desk.accept(d, note({ sender: 'user:u-2' }), NOW + 1)
    const gh = github()
    const failing = {
      ...d,
      prepare: (query: string) => {
        const statement = d.prepare(query)
        return query.startsWith('update feedback set issue')
          ? {
              ...statement,
              bind: () => ({ ...statement, run: () => Promise.reject(new Error('busy')) })
            }
          : statement
      }
    } as typeof d
    await expect(desk.sweep(failing, 'token', gh.fetchImpl, NOW + 2)).rejects.toThrow(
      'filed note(s) 1, 2 on GitHub but could not mark them'
    )
    expect(gh.posted).toHaveLength(2)
  })
})
