import { afterEach, describe, expect, test } from 'bun:test'
import type { LitElement } from 'lit'
import '../src/sheet'
import '../src/sheet-columns'
import '../src/stat-row'
import type { StSheet } from '../src/sheet'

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

describe('st-sheet', () => {
  test('puts the pages to the right of the name, in one band, with the actions', async () => {
    const sheet = await mount(
      '<st-sheet><h1 slot="head">Aisha</h1><nav slot="pages"><a href="/c/1/">Sheet</a></nav>' +
        '<div slot="actions"><button>Share</button></div><p>Page</p></st-sheet>'
    )
    const top = shadow(sheet).querySelector('[part="top"]')
    const parts = [...(top?.children ?? [])].map(el => el.getAttribute('part'))
    expect(parts).toEqual(['head', 'pages', 'actions'])
    expect(shadow(sheet).querySelector('[part="pages"]')?.hasAttribute('hidden')).toBe(false)
  })

  test('holds the stat rows under the band and a bar that shows only when compact', async () => {
    const sheet = await mount<StSheet>(
      '<st-sheet><st-stat-row slot="stats" label="Traits"><span>Agility</span></st-stat-row>' +
        '<div slot="bar">HP 2/6</div><p>Page</p></st-sheet>'
    )
    const root = shadow(sheet)
    const bar = root.querySelector('[part="bar"]')
    expect(root.querySelector('[part="stats"]')?.hasAttribute('hidden')).toBe(false)
    expect(root.querySelector('.bar-holder')?.hasAttribute('hidden')).toBe(false)
    expect(bar?.hasAttribute('inert')).toBe(true)
    sheet.compact = true
    await sheet.updateComplete
    expect(sheet.hasAttribute('compact')).toBe(true)
    expect(bar?.hasAttribute('inert')).toBe(false)
    expect(bar?.getAttribute('aria-hidden')).toBe('false')
  })

  test('in halves, puts what you mark in a side half, before the pages and the page', async () => {
    const sheet = await mount<StSheet>(
      '<st-sheet halves><h1 slot="head">Wren</h1><nav slot="pages"><a href="/c/1/">Play</a></nav>' +
        '<button slot="actions">Share</button><p slot="stats">Grit 3</p><p>Page</p></st-sheet>'
    )
    const parts = [...(shadow(sheet).querySelector('.halves')?.children ?? [])]
    expect(parts.map(el => el.getAttribute('part'))).toEqual([
      'head',
      'actions',
      'side',
      'pages',
      'light'
    ])
    expect(shadow(sheet).querySelector('[part="side"] slot[name="stats"]')).not.toBeNull()
    expect(shadow(sheet).querySelectorAll('slot:not([name])')).toHaveLength(1)
    sheet.halves = false
    await sheet.updateComplete
    expect(shadow(sheet).querySelector('.halves')).toBeNull()
    expect(shadow(sheet).querySelector('[part="top"]')).not.toBeNull()
  })

  test('in halves, the bar shows only once the halves are stacked', async () => {
    const sheet = await mount<StSheet>(
      '<st-sheet halves><p slot="stats">Grit 3</p><div slot="bar">Grit 3</div><p>Page</p></st-sheet>'
    )
    const at = (selector: string, rect: Partial<DOMRect>) => {
      const part = shadow(sheet).querySelector(selector) as HTMLElement
      part.getBoundingClientRect = () => rect as DOMRect
    }
    at('[part="stats"]', { width: 300, height: 60 })
    at('.bar-holder', { top: 0 })
    at('.bar-mark', { top: -200 })
    at('[part="bar"]', { height: 40 })
    at('.side', { top: -200 })
    at('.light', { top: -200 })
    sheet.getBoundingClientRect = () => ({ bottom: 2000 }) as DOMRect
    const scrolled = async () => {
      window.dispatchEvent(new Event('scroll'))
      await new Promise(resolve => setTimeout(resolve, 40))
      await sheet.updateComplete
    }
    await scrolled()
    expect(sheet.compact).toBe(false)
    at('.side', { top: -900 })
    await scrolled()
    expect(sheet.compact).toBe(true)
  })

  test('turns compact once its stat rows scroll above the bar line, also after a move', async () => {
    const sheet = await mount<StSheet>(
      '<st-sheet><st-stat-row slot="stats"><span>HP</span></st-stat-row><div slot="bar">HP</div><p>Page</p></st-sheet>'
    )
    const stats = shadow(sheet).querySelector('[part="stats"]') as HTMLElement
    const holder = shadow(sheet).querySelector('.bar-holder') as HTMLElement
    const mark = shadow(sheet).querySelector('.bar-mark') as HTMLElement
    let bottom = 120
    // The mark follows the rows' foot; the holder stops at the top (0) and sticks there.
    mark.getBoundingClientRect = () => ({ top: bottom }) as DOMRect
    holder.getBoundingClientRect = () => ({ top: Math.max(bottom, 0) }) as DOMRect
    let end = 2000
    const barPart = shadow(sheet).querySelector('[part="bar"]') as HTMLElement
    barPart.getBoundingClientRect = () => ({ height: 40 }) as DOMRect
    sheet.getBoundingClientRect = () => ({ bottom: end }) as DOMRect
    stats.getBoundingClientRect = () => ({ bottom, width: 300, height: 60 }) as DOMRect
    const scrolled = async () => {
      window.dispatchEvent(new Event('scroll'))
      await new Promise(resolve => setTimeout(resolve, 40))
      await sheet.updateComplete
    }
    await scrolled()
    expect(sheet.compact).toBe(false)
    bottom = -5
    await scrolled()
    expect(sheet.compact).toBe(true)
    // Near the sheet's end there is no room for the bar: it goes before it covers the footer.
    end = 0
    await scrolled()
    expect(sheet.compact).toBe(false)
    end = 2000
    const box = document.createElement('div')
    document.body.append(box)
    box.append(sheet)
    bottom = 80
    await scrolled()
    expect(sheet.compact).toBe(false)
  })

  test('stays open while the sheet is not laid out', async () => {
    const sheet = await mount<StSheet>(
      '<st-sheet><st-stat-row slot="stats"><span>HP</span></st-stat-row><div slot="bar">HP</div></st-sheet>'
    )
    const stats = shadow(sheet).querySelector('[part="stats"]') as HTMLElement
    stats.getBoundingClientRect = () => ({ bottom: 0, width: 0, height: 0 }) as DOMRect
    window.dispatchEvent(new Event('scroll'))
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(sheet.compact).toBe(false)
  })

  test('never turns compact without a bar', async () => {
    const sheet = await mount<StSheet>(
      '<st-sheet><st-stat-row slot="stats"><span>HP</span></st-stat-row><p>Page</p></st-sheet>'
    )
    const stats = shadow(sheet).querySelector('[part="stats"]') as HTMLElement
    stats.getBoundingClientRect = () => ({ bottom: -50, width: 300, height: 60 }) as DOMRect
    const mark = shadow(sheet).querySelector('.bar-mark') as HTMLElement
    mark.getBoundingClientRect = () => ({ top: -50 }) as DOMRect
    window.dispatchEvent(new Event('scroll'))
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(sheet.compact).toBe(false)
  })

  test('never turns compact without stat rows', async () => {
    const sheet = await mount<StSheet>('<st-sheet><div slot="bar">HP</div><p>Page</p></st-sheet>')
    window.dispatchEvent(new Event('scroll'))
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(sheet.compact).toBe(false)
  })

  test('leaves out what it was not given, and names the rail At the table', async () => {
    const sheet = await mount('<st-sheet><p>Page</p></st-sheet>')
    const root = shadow(sheet)
    for (const part of ['head', 'pages', 'actions', 'stats'])
      expect(root.querySelector(`[part="${part}"]`)?.hasAttribute('hidden')).toBe(true)
    expect(root.querySelector('.bar-holder')?.hasAttribute('hidden')).toBe(true)
    const rail = root.querySelector('aside')
    expect(rail?.hasAttribute('hidden')).toBe(true)
    expect(rail?.getAttribute('aria-label')).toBe('At the table')
    expect(root.querySelector('main')).toBeNull()
  })

  test('shows the rail beside the page when the sheet sits in a campaign', async () => {
    const sheet = await mount(
      '<st-sheet rail-label="Campaign"><p>Page</p><section slot="rail">Party</section></st-sheet>'
    )
    const root = shadow(sheet)
    expect(root.querySelector('aside')?.getAttribute('aria-label')).toBe('Campaign')
    expect(root.querySelector('.body')?.classList.contains('has-rail')).toBe(true)
  })
})

describe('st-stat-row', () => {
  test('is a named group of cells with its buttons at the end', async () => {
    const row = await mount(
      '<st-stat-row label="Trackers"><span>HP</span><span>Stress</span><span slot="end"><button title="2d12">Roll</button></span></st-stat-row>'
    )
    const root = shadow(row)
    const strip = root.querySelector('[part="row"]')
    expect(strip?.getAttribute('role')).toBe('group')
    expect(strip?.getAttribute('aria-label')).toBe('Trackers')
    expect(root.querySelector('[part="end"]')?.hasAttribute('hidden')).toBe(false)
  })

  test('without a label or buttons it is a plain row', async () => {
    const row = await mount('<st-stat-row tiles><span>Agility</span></st-stat-row>')
    const root = shadow(row)
    expect(root.querySelector('[part="row"]')?.getAttribute('role')).toBe('presentation')
    expect(root.querySelector('[part="end"]')?.hasAttribute('hidden')).toBe(true)
    expect(row.hasAttribute('tiles')).toBe(true)
  })
})

describe('st-sheet-columns', () => {
  test('lays every child out as a column', async () => {
    const cols = await mount('<st-sheet-columns><div>A</div><div>B</div></st-sheet-columns>')
    expect(shadow(cols).querySelector('[part="columns"] slot')).not.toBeNull()
  })
})

test('st-sheet hears a scroll box inside a shadow root', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML =
    '<div class="box"><st-sheet><st-stat-row slot="stats"><span>HP</span></st-stat-row><div slot="bar">HP</div></st-sheet></div>'
  const sheet = root.querySelector('st-sheet') as StSheet
  await sheet.updateComplete
  const inner = shadow(sheet)
  const stats = inner.querySelector('[part="stats"]') as HTMLElement
  const holder = inner.querySelector('.bar-holder') as HTMLElement
  const mark = inner.querySelector('.bar-mark') as HTMLElement
  stats.getBoundingClientRect = () => ({ bottom: -5, width: 300, height: 60 }) as DOMRect
  mark.getBoundingClientRect = () => ({ top: -5 }) as DOMRect
  holder.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
  sheet.getBoundingClientRect = () => ({ bottom: 2000 }) as DOMRect
  root.querySelector('.box')?.dispatchEvent(new Event('scroll'))
  await new Promise(resolve => setTimeout(resolve, 40))
  expect(sheet.compact).toBe(true)
})
