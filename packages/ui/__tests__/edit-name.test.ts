import { afterEach, describe, expect, test } from 'bun:test'
import type { StEditName } from '../src/edit-name'
import '../src/edit-name'

async function mount(attributes = 'editable') {
  document.body.innerHTML = `<st-edit-name value="The Salt Road" ${attributes}></st-edit-name>`
  const element = document.querySelector('st-edit-name') as StEditName
  await element.updateComplete
  const root = element.shadowRoot as ShadowRoot
  const renamed: string[] = []
  let saving = false
  element.addEventListener('st-rename', event => {
    renamed.push((event as CustomEvent<{ value: string }>).detail.value)
    if (saving) event.preventDefault()
  })
  const field = (): HTMLInputElement | null => root.querySelector('input')
  return {
    element,
    root,
    renamed,
    field,
    saveFirst: () => {
      saving = true
    },
    open: async () => {
      root.querySelector('button')?.click()
      await element.updateComplete
    },
    press: async (key: string, value?: string) => {
      const input = field()
      if (value !== undefined && input) input.value = value
      input?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await element.updateComplete
    }
  }
}

afterEach(() => document.body.replaceChildren())

describe('<st-edit-name>', () => {
  test('has a pencil only for whoever may change it', async () => {
    const { root } = await mount('')
    expect(root.textContent).toContain('The Salt Road')
    expect(root.querySelector('button')).toBeNull()
  })

  test('Enter gives the new name, trimmed, and shows it', async () => {
    const { element, field, open, press, renamed } = await mount()
    await open()
    expect(field()?.value).toBe('The Salt Road')
    await press('Enter', '  The Salt Coast ')
    expect(renamed).toEqual(['The Salt Coast'])
    expect(element.value).toBe('The Salt Coast')
    expect(field()).toBeNull()
  })

  test('Escape, an empty name and the same name change nothing', async () => {
    const { element, field, open, press, renamed } = await mount()
    for (const [key, value] of [
      ['Escape', 'Other'],
      ['Enter', '  '],
      ['Enter', 'The Salt Road']
    ] as const) {
      await open()
      await press(key, value)
      expect(field()).toBeNull()
    }
    expect(renamed).toEqual([])
    expect(element.value).toBe('The Salt Road')
  })

  test('a campaign with no name yet opens an empty field', async () => {
    const { element, root, field, open, press, renamed } = await mount()
    for (const none of [undefined, null]) {
      element.value = none
      await element.updateComplete
      expect(root.querySelector('[part="name"]')?.textContent).toBe('Untitled')
      await open()
      expect(field()?.value).toBe('')
      await press('Enter')
    }
    expect(renamed).toEqual([])
  })

  test('a page that saves first keeps the field open until it has', async () => {
    const { element, root, field, open, press, renamed, saveFirst } = await mount()
    saveFirst()
    await open()
    await press('Enter', 'The Salt Coast')
    element.busy = true
    await element.updateComplete
    await press('Enter')
    await press('Escape')
    expect(renamed).toEqual(['The Salt Coast'])
    expect(field()?.value).toBe('The Salt Coast')

    element.busy = false
    element.error = 'That name is taken.'
    await element.updateComplete
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('That name is taken.')
    expect(field()?.value).toBe('The Salt Coast')

    // The page never cleared it: left and opened again, it is not said of the new try.
    await press('Escape')
    await open()
    expect(root.querySelector('[role="alert"]')).toBeNull()
    await press('Enter', 'The Salt Shore')
    element.value = 'The Salt Shore'
    await element.updateComplete
    expect(field()).toBeNull()
    expect(root.textContent).toContain('The Salt Shore')
  })
})
