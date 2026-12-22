import { afterEach, describe, expect, test } from 'bun:test'
import type { LitElement } from 'lit'
import '../src/kith/managed-by'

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

describe('st-managed-by', () => {
  test('names the table on Kith and links to it', async () => {
    const line = await mount(
      '<st-managed-by name="The Hollow Crown" href="https://kith.town/table/campaign/c1"></st-managed-by>'
    )
    const link = shadow(line).querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://kith.town/table/campaign/c1')
    expect(link?.textContent).toBe('The Hollow Crown')
    expect(shadow(line).querySelector('p')?.textContent).toContain('Run on Kith')
  })

  test("invites an unmanaged table to Kith's front door", async () => {
    const line = await mount('<st-managed-by></st-managed-by>')
    const link = shadow(line).querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://kith.town/')
    expect(link?.textContent).toBe('Run this campaign on kith.town')
  })

  test("takes the site's own words, and a new tab gets noopener", async () => {
    const line = await mount('<st-managed-by target="_blank">Plan it on Kith</st-managed-by>')
    const link = shadow(line).querySelector('a')
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toContain('noopener')
    expect(link?.querySelector('slot')).not.toBeNull()
  })
})

test('st-managed-by shows a named table with no address without a link', async () => {
  const line = await mount('<st-managed-by name="The Hollow Crown"></st-managed-by>')
  expect(shadow(line).querySelector('a')).toBeNull()
  expect(shadow(line).querySelector('slot')?.textContent).toBe('The Hollow Crown')
})
