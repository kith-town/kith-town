import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { confirmDialog } from '../src/confirm'
import type { StConfirm } from '../src/confirm'
import type { StDialog } from '../src/dialog'
import '../src/dialog'
import type { Place } from '../src/focus'
import { backTo, focusPage, keepPlace, markPlace } from '../src/focus'
import '../src/offline'
import { say } from '../src/say'

const settle = (ms = 60): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))
const byId = (id: string): HTMLElement => document.getElementById(id) as HTMLElement

beforeEach(() => {
  document.body.innerHTML = ''
})
afterEach(() => {
  document.body.innerHTML = ''
})

describe('focus that keeps its place', () => {
  const list = (...names: string[]): void => {
    document.body.innerHTML = `<main><h1>Bag</h1><section><h2 id="own">Things</h2><ul>${names
      .map(name => `<li><button id="${name}">Remove ${name}</button></li>`)
      .join('')}</ul></section></main>`
  }

  test('a removed row gives it to the one that takes its place', async () => {
    list('rope', 'lamp')
    byId('rope').focus()
    keepPlace(byId('rope'))
    byId('rope').closest('li')?.remove()
    await settle()
    expect(document.activeElement?.id).toBe('lamp')
  })

  test('the last row gives it to the list’s heading', async () => {
    list('rope')
    byId('rope').focus()
    keepPlace(byId('rope'))
    byId('rope').closest('li')?.remove()
    await settle()
    expect(document.activeElement?.id).toBe('own')
  })

  test('a page changed in place gives it to its name, unless something has it', async () => {
    list('rope')
    focusPage()
    await settle()
    expect(document.activeElement?.localName).toBe('h1')
    byId('rope').focus()
    focusPage()
    await settle()
    expect(document.activeElement?.id).toBe('rope')
  })

  test('a closed message gives it back, to the keyboard only', async () => {
    list('rope')
    byId('rope').focus()
    let place: Place = []
    markPlace(marked => {
      place = marked
    })
    await settle()
    byId('rope').blur()
    backTo(place, { detail: 1 })
    await settle()
    expect(document.activeElement).toBe(document.body)
    backTo(place, { detail: 0 })
    await settle()
    expect(document.activeElement?.id).toBe('rope')
  })
})

test('say keeps one line a page, and says the last thing', async () => {
  say('Fear 4 of 12')
  say('Fear 5 of 12')
  await settle(150)
  const lines = document.querySelectorAll('[data-st-say]')
  expect(lines).toHaveLength(1)
  expect(lines[0]?.getAttribute('role')).toBe('status')
  expect(lines[0]?.textContent).toBe('Fear 5 of 12')
})

test('say speaks inside the open dialog, whose page is silent', async () => {
  document.body.innerHTML = '<st-dialog heading="Gear"><p>Bear</p></st-dialog>'
  const dialog = document.querySelector('st-dialog') as StDialog
  dialog.open = true
  await dialog.updateComplete
  say('Bear added')
  await settle(150)
  expect(dialog.querySelector('[data-st-say]')?.textContent).toBe('Bear added')
})

describe('a question', () => {
  const asked = (): StConfirm => document.querySelector('st-confirm') as StConfirm
  const inside = (selector: string): HTMLElement =>
    asked().shadowRoot?.querySelector(selector) as HTMLElement

  test('that can’t be taken back starts on its safe button', async () => {
    const answer = confirmDialog({ heading: 'Delete Wren?', confirmLabel: 'Delete', danger: true })
    await settle()
    expect(asked().shadowRoot?.activeElement?.className).toBe('safe')
    inside('.safe').click()
    expect(await answer).toBe(false)
  })

  test('has room for something to do first, which leaves it open', async () => {
    let copies = 0
    const answer = confirmDialog({
      heading: 'Delete Wren?',
      first: { label: 'Export a copy first', does: () => copies++ }
    })
    await settle()
    inside('.first').click()
    expect(copies).toBe(1)
    expect(asked().open).toBe(true)
    inside('[slot="actions"]:not(.safe)').click()
    expect(await answer).toBe(true)
  })
})

describe('a guarded dialog', () => {
  const mount = async (): Promise<StDialog> => {
    document.body.innerHTML =
      '<st-dialog guard heading="Rename"><input id="name" aria-label="Name" /></st-dialog>'
    const dialog = document.querySelector('st-dialog') as StDialog
    dialog.open = true
    await dialog.updateComplete
    return dialog
  }

  test('closes as any other while nothing is typed', async () => {
    const dialog = await mount()
    dialog.close('backdrop')
    expect(dialog.open).toBe(false)
  })

  test('once typed in, a press outside does nothing and Escape asks', async () => {
    const dialog = await mount()
    byId('name').dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    dialog.close('backdrop')
    expect(dialog.open).toBe(true)
    expect(document.querySelectorAll('st-dialog')).toHaveLength(1)
    dialog.close('escape')
    await settle()
    expect(dialog.open).toBe(true)
    document.querySelector<HTMLElement>('st-button[variant="danger"]')?.click()
    await settle()
    expect(dialog.open).toBe(false)
  })

  test('taken off the page, its question goes with it', async () => {
    const dialog = await mount()
    byId('name').dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    dialog.close('escape')
    await settle()
    expect(document.querySelectorAll('st-dialog')).toHaveLength(2)
    dialog.remove()
    expect(document.querySelectorAll('st-dialog')).toHaveLength(0)
  })

  test('its own close button closes it without asking', async () => {
    const dialog = await mount()
    byId('name').dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    dialog.close('button')
    expect(dialog.open).toBe(false)
  })
})

test('st-offline shows its line only while the browser is offline, and says when that changes', async () => {
  document.body.innerHTML = '<st-offline>You’re offline. The rules still work.</st-offline>'
  const line = document.querySelector('st-offline') as HTMLElement & {
    updateComplete: Promise<boolean>
  }
  const heard: boolean[] = []
  line.addEventListener('st-connection', event => {
    heard.push((event as CustomEvent<{ online: boolean }>).detail.online)
  })
  await line.updateComplete
  expect(line.shadowRoot?.querySelector('[part="line"]')).toBeNull()
  const own = Object.getOwnPropertyDescriptor(navigator, 'onLine')
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
  window.dispatchEvent(new Event('offline'))
  await line.updateComplete
  expect(line.shadowRoot?.querySelector('[part="line"]')).not.toBeNull()
  if (own) Object.defineProperty(navigator, 'onLine', own)
  else Reflect.deleteProperty(navigator, 'onLine')
  window.dispatchEvent(new Event('online'))
  await line.updateComplete
  expect(line.shadowRoot?.querySelector('[part="line"]')).toBeNull()
  expect(heard).toEqual([false, true])
})
