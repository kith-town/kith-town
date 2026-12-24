import { describe, expect, it, spyOn } from 'bun:test'
import { testDatabase } from '@kithtown/worker/d1/testing'
import {
  FEEDBACK_DEFAULTS,
  FEEDBACK_SQL,
  type FeedbackMailBinding,
  type FeedbackNote,
  feedbackDesk,
  feedbackPage
} from '@kithtown/worker/feedback'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 9, 25, 12)

const desk = feedbackDesk({
  to: 'feedback@lantern.example',
  name: 'Lantern feedback',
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

/** A stand-in email binding that keeps what it sends, or refuses every one. */
function mailbox(ok = true) {
  const sent: Parameters<FeedbackMailBinding['send']>[0][] = []
  const mail: FeedbackMailBinding = {
    send: async message => {
      if (!ok) throw new Error('daily quota exceeded')
      sent.push(message)
      return { messageId: `m${sent.length}` }
    }
  }
  return { mail, sent }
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
      to: 'a@b.example',
      name: 'x',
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
  it('emails each waiting note once, then drops its text', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    await desk.accept(d, note({ kind: 'suggestion', text: 'Add a brass theme please.' }), NOW)
    const box = mailbox()
    expect(await desk.sweep(d, box.mail, { now: NOW + 1 })).toEqual({
      sent: 2,
      failed: 0,
      dropped: 0
    })
    expect(box.sent.map(m => [m.from, m.to, m.subject])).toEqual([
      [
        { email: 'feedback@lantern.example', name: 'Lantern feedback' },
        'feedback@lantern.example',
        'Report: The lantern page lists no wicks.'
      ],
      [
        { email: 'feedback@lantern.example', name: 'Lantern feedback' },
        'feedback@lantern.example',
        'Suggestion: Add a brass theme please.'
      ]
    ])
    // Never who sent it.
    expect(JSON.stringify(box.sent)).not.toContain('u-1')
    expect(rows(d)).toEqual([
      { id: 1, text: null, issue: 0, attempts: 0 },
      { id: 2, text: null, issue: 0, attempts: 0 }
    ])
    await desk.sweep(d, box.mail, { now: NOW + 2 })
    expect(box.sent).toHaveLength(2)
  })

  it('says when a note is from staging', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    const box = mailbox()
    await desk.sweep(d, box.mail, { now: NOW, staging: true })
    expect(box.sent[0]?.subject).toBe('[staging] Report: The lantern page lists no wicks.')
  })

  it('without a binding sends nothing; a refusal counts an attempt and waits', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    expect((await desk.sweep(d, undefined, { now: NOW })).sent).toBe(0)
    expect(await desk.sweep(d, mailbox(false).mail, { now: NOW })).toMatchObject({
      sent: 0,
      failed: 1
    })
    expect(rows(d)).toEqual([
      { id: 1, text: 'The lantern page lists no wicks.', issue: null, attempts: 1 }
    ])
  })

  it('never sends a note another sweep holds', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    d.sqlite.query('update feedback set filing_since = ?1').run(NOW)
    const box = mailbox()
    await desk.sweep(d, box.mail, { now: NOW + 60_000 })
    expect(box.sent).toHaveLength(0)
    await desk.sweep(d, box.mail, { now: NOW + 16 * 60_000 })
    expect(box.sent).toHaveLength(1)
  })

  it('deletes a sent row a day old and a note a week unsent', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    await desk.sweep(d, mailbox().mail, { now: NOW })
    await desk.accept(d, note({ sender: 'user:u-2' }), NOW)
    expect((await desk.sweep(d, undefined, { now: NOW + DAY + 1 })).dropped).toBe(1)
    expect((await desk.sweep(d, undefined, { now: NOW + 7 * DAY + 1 })).dropped).toBe(1)
    expect(rows(d)).toEqual([])
  })

  it('reports why a note was refused, once a sweep, and any note deleted unsent', async () => {
    const said = spyOn(console, 'error').mockImplementation(() => undefined)
    said.mockClear()
    try {
      const d = db()
      await desk.accept(d, note(), NOW)
      await desk.accept(d, note({ sender: 'user:u-2' }), NOW)
      await desk.sweep(d, mailbox(false).mail, { now: NOW })
      expect(said).toHaveBeenCalledTimes(1)
      expect(String(said.mock.calls[0]?.[0])).toContain('quota')
      said.mockClear()
      expect((await desk.sweep(d, mailbox(false).mail, { now: NOW + 7 * DAY + 1 })).dropped).toBe(2)
      expect(said).toHaveBeenCalledTimes(1)
      expect(said.mock.calls[0]?.[1]).toMatchObject({ step: 'feedback-dropped', notes: 2 })
      // Never the player's words.
      expect(JSON.stringify(said.mock.calls)).not.toContain('wicks')
      said.mockClear()
      await desk.accept(d, note(), NOW)
      await desk.sweep(d, mailbox().mail, { now: NOW })
      await desk.sweep(d, mailbox().mail, { now: NOW + DAY + 1 })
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

describe('the email', () => {
  it('carries the note as written, and names where it came from', () => {
    const text = `Two words\n${'y'.repeat(80)}`
    expect(desk.mailFor({ kind: 'suggestion', source: 'bot', text, page: '/x/y/' })).toEqual({
      subject: 'Suggestion: Two words',
      text: `${text}\n\n--\nSent from the bot (/lantern feedback).\nPage: /x/y/\n`
    })
    expect(desk.mailFor({ ...note(), text: 'z'.repeat(80) }).subject).toBe(
      `Report: ${'z'.repeat(69)}…`
    )
  })

  it('keeps a line break or control character out of the subject', () => {
    expect(desk.mailFor({ ...note(), text: 'Hi\r\nBcc: x@y.example' }).subject).toBe('Report: Hi')
    expect(desk.mailFor({ ...note(), text: 'a\tb\u0000c' }).subject).toBe('Report: a b c')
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
    expect(desk.mailFor({ ...note(), page: '/x\n@team' }).text).not.toContain('Page:')
    expect(desk.mailFor({ ...note(), source: '__proto__' }).text).toContain('Sent from this site.')
  })

  it('an emoji at the cut is never split', () => {
    const { subject } = desk.mailFor({
      ...note(),
      text: `${'a'.repeat(68)}🔥 broken and more words`
    })
    expect(subject).toBe(`Report: ${'a'.repeat(68)}🔥…`)
  })
})

describe('a sweep with a note that keeps failing', () => {
  it('tries notes that failed least first, so a refused one cannot block the rest', async () => {
    const d = db()
    await desk.accept(d, note({ text: 'refused forever, oldest' }), NOW)
    await desk.accept(d, note({ sender: 'user:u-2', text: 'a later note that goes' }), NOW + 1)
    d.sqlite.query('update feedback set attempts = 5 where id = 1').run()
    const box = mailbox()
    await desk.sweep(d, box.mail, { now: NOW + 2 })
    expect(box.sent[0]?.text).toContain('a later note that goes')
  })
})

describe('a database that will not mark a sent note', () => {
  it('sends the rest of the batch, then says so', async () => {
    const d = db()
    await desk.accept(d, note(), NOW)
    await desk.accept(d, note({ sender: 'user:u-2' }), NOW + 1)
    const box = mailbox()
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
    await expect(desk.sweep(failing, box.mail, { now: NOW + 2 })).rejects.toThrow(
      'sent note(s) 1, 2 but could not mark them'
    )
    expect(box.sent).toHaveLength(2)
  })
})
