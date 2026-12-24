import { afterEach, describe, expect, test } from 'bun:test'
import type { LitElement } from 'lit'
import '../src/kith/campaign'
import '../src/tab'
import '../src/tab-list'
import '../src/tab-panel'
import '../src/tabs'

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

describe('st-campaign', () => {
  test('lays out the head, the tabs, the main column and a named rail', async () => {
    const page = await mount(
      '<st-campaign rail-label="Table side"><h1 slot="head">The Drowned Lantern</h1>' +
        '<nav slot="tabs">Tabs</nav><p>Main</p><section slot="rail">Kith.town</section></st-campaign>'
    )
    const root = shadow(page)
    expect(root.querySelector('[part="main"] slot:not([name])')).not.toBeNull()
    const rail = root.querySelector('aside')
    expect(rail?.getAttribute('aria-label')).toBe('Table side')
    expect(rail?.hasAttribute('hidden')).toBe(false)
    expect(root.querySelector('.body')?.classList.contains('has-rail')).toBe(true)
    expect(root.querySelector('main')).toBeNull()
  })

  test('in halves, makes the rail the side half and puts the tabs before it', async () => {
    const page = await mount(
      '<st-campaign halves rail-label="Next session"><h1 slot="head">The Drowned Lantern</h1>' +
        '<button slot="actions">Open</button><nav slot="tabs">Tabs</nav><p>Main</p><p slot="rail">Friday</p></st-campaign>'
    )
    const parts = [...shadow(page).querySelectorAll('.halves > [part], .name-row > [part]')]
    expect(parts.map(el => el.getAttribute('part'))).toEqual([
      'head',
      'actions',
      'tabs',
      'rail',
      'body'
    ])
    expect(shadow(page).querySelector('aside.side')?.getAttribute('aria-label')).toBe(
      'Next session'
    )
    expect(shadow(page).querySelector('.halves')?.classList.contains('has-side')).toBe(true)
  })

  test('leaves out the head, tabs and rail it was not given', async () => {
    const page = await mount('<st-campaign><p>Main</p></st-campaign>')
    const root = shadow(page)
    expect(root.querySelector('aside')?.hasAttribute('hidden')).toBe(true)
    expect(root.querySelector('aside')?.getAttribute('aria-label')).toBe('Campaign side')
    expect(root.querySelector('[part="head"]')?.hasAttribute('hidden')).toBe(true)
    expect(root.querySelector('[part="tabs"]')?.hasAttribute('hidden')).toBe(true)
  })
})

test('its tab row works inside st-tabs', async () => {
  document.body.innerHTML =
    '<st-tabs label="Campaign"><st-campaign><st-tab-list slot="tabs"><st-tab>Overview</st-tab><st-tab>Party</st-tab></st-tab-list>' +
    '<st-tab-panel>One</st-tab-panel><st-tab-panel>Two</st-tab-panel></st-campaign></st-tabs>'
  const tabs = document.querySelector('st-tabs') as LitElement
  await tabs.updateComplete
  await new Promise(resolve => setTimeout(resolve, 0))
  const written = [...document.querySelectorAll<LitElement>('st-tab')]
  const panels = [...document.querySelectorAll('st-tab-panel')]
  await Promise.all(written.map(tab => tab.updateComplete))
  expect(written.map(tab => tab.getAttribute('role'))).toEqual(['tab', 'tab'])
  expect(written[1]?.getAttribute('aria-controls')).toBe(panels[1]?.id)
  written[1]?.click()
  await tabs.updateComplete
  expect(panels[1]?.hasAttribute('selected')).toBe(true)
})
