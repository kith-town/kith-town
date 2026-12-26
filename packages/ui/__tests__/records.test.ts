import { afterEach, describe, expect, test } from 'bun:test'
import type { LitElement } from 'lit'
import '../src/inbox-item'
import type { StMonth } from '../src/month'
import { monthWeeks } from '../src/month'
import '../src/month'
import '../src/status'

afterEach(() => {
  document.body.replaceChildren()
})

async function mount<E extends LitElement>(markup: string): Promise<E> {
  document.body.innerHTML = markup
  const element = document.body.firstElementChild as E
  await element.updateComplete
  return element
}

const shadow = (element: Element): ShadowRoot => {
  if (element.shadowRoot === null) throw new Error(`${element.tagName} has no shadow root`)
  return element.shadowRoot
}

describe('st-status', () => {
  test('is the site word after a dot that screen readers skip', async () => {
    const status = await mount('<st-status tone="danger">On hold</st-status>')
    expect(status.getAttribute('tone')).toBe('danger')
    expect(shadow(status).querySelector('[part="dot"]')?.getAttribute('aria-hidden')).toBe('true')
    expect(status.textContent).toBe('On hold')
  })

  test('defaults to the neutral tone', async () => {
    const status = await mount('<st-status>Played</st-status>')
    expect(status.getAttribute('tone')).toBe('neutral')
  })
})

describe('st-inbox-item', () => {
  test('lays out its heading, time, detail and actions', async () => {
    const item = await mount(
      '<st-inbox-item heading="Mira can\'t make Thursday" time="12 min ago" datetime="2026-12-12T05:23Z">' +
        '<st-status slot="status" tone="danger">On hold</st-status><span slot="source">The Hollow Crown</span>' +
        '4 in, 1 out.<button slot="actions">Call it off</button></st-inbox-item>'
    )
    const root = shadow(item)
    expect(root.querySelector('h3')?.textContent).toBe("Mira can't make Thursday")
    expect(root.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-12T05:23Z')
    expect(root.querySelector('[part="detail"]')?.hasAttribute('hidden')).toBe(false)
    expect(root.querySelector('[part="actions"]')?.hasAttribute('hidden')).toBe(false)
  })

  test('hides the detail line and the actions when it has neither', async () => {
    const item = await mount('<st-inbox-item heading="Recap written"></st-inbox-item>')
    const root = shadow(item)
    expect(root.querySelector('[part="detail"]')?.hasAttribute('hidden')).toBe(true)
    expect(root.querySelector('[part="actions"]')?.hasAttribute('hidden')).toBe(true)
    expect(root.querySelector('time')).toBeNull()
  })
})

describe('st-month', () => {
  test('monthWeeks pads the month to whole weeks from the week start', () => {
    // December 2026 starts on a Tuesday.
    const monday = monthWeeks('2026-12', 1)
    expect(monday[0]?.slice(0, 2)).toEqual([null, { date: '2026-12-01', day: 1 }])
    expect(monday.every(week => week.length === 7)).toBe(true)
    expect(monday.flat().filter(cell => cell !== null).length).toBe(31)
    const sunday = monthWeeks('2026-12', 0)
    expect(sunday[0]?.[2]).toEqual({ date: '2026-12-01', day: 1 })
    expect(() => monthWeeks('2026-13')).toThrow(RangeError)
    expect(() => monthWeeks('December')).toThrow(RangeError)
  })

  test('gives each day a slot named by its date and marks today', async () => {
    const month = await mount<StMonth>(
      '<st-month month="2026-12" today="2026-12-12" locale="en-GB"><a slot="2026-12-18" href="/t/">The Hollow Crown</a></st-month>'
    )
    const root = shadow(month)
    expect(root.querySelector('caption')?.textContent).toBe('December 2026')
    expect(root.querySelectorAll('td[data-date]').length).toBe(31)
    expect(root.querySelector('td[aria-current="date"]')?.getAttribute('data-date')).toBe(
      '2026-12-12'
    )
    const slot = root.querySelector('slot[name="2026-12-18"]') as HTMLSlotElement
    expect(slot).not.toBeNull()
    expect(root.querySelectorAll('thead th').length).toBe(7)
    expect(root.querySelector('thead abbr')?.getAttribute('title')).toBe('Monday')
  })

  test('draws nothing for a month it cannot read, and no caption for an empty heading', async () => {
    const bad = await mount<StMonth>('<st-month month="soon"></st-month>')
    expect(shadow(bad).querySelector('table')).toBeNull()
    const thirteenth = await mount<StMonth>('<st-month month="2026-13"></st-month>')
    expect(shadow(thirteenth).querySelector('table')).toBeNull()
    const odd = await mount<StMonth>(
      '<st-month month="2026-12" week-start="sunday" locale="en-GB"></st-month>'
    )
    expect(shadow(odd).querySelector('thead abbr')?.getAttribute('title')).toBe('Monday')
    const bare = await mount<StMonth>('<st-month month="2026-12" heading=""></st-month>')
    expect(shadow(bare).querySelector('caption')).toBeNull()
  })
})
