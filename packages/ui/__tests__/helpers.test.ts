import { beforeEach, describe, expect, test } from 'bun:test'
import { confirmDialog } from '../src/confirm'
import { pressable } from '../src/focus'
import { hold } from '../src/held'
import '../src/menu'
import type { StMenu } from '../src/menu'
import '../src/month'
import type { StMonth } from '../src/month'
import { roving } from '../src/roving'
import '../src/save-bar'
import type { StSaveBar } from '../src/save-bar'
import '../src/search'
import type { StSearch } from '../src/search'
import { Stepper } from '../src/stepper'
import { makeRoom } from '../src/stuck'
import type { StToaster } from '../src/toaster'
import '../src/toaster'

const settle = (ms = 60): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))
const byId = (id: string): HTMLElement => document.getElementById(id) as HTMLElement
const press = (at: Element, key: string): boolean =>
  at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('Stepper', () => {
  test('quick presses count from the last one asked for, and fall back once saves are in', () => {
    const saved: number[] = []
    let heard: () => void = () => undefined
    const stepper = new Stepper({
      value: 1,
      max: 3,
      onChange: next => saved.push(next),
      onSettled: then => {
        heard = then
        return () => undefined
      },
      told: () => undefined
    })
    stepper.click(1)
    stepper.click(1)
    stepper.click(1)
    expect(saved).toEqual([2, 3])
    expect([stepper.shown, stepper.atMax]).toEqual([3, true])
    // The last save was refused.
    stepper.update({ value: 2 })
    expect(stepper.shown).toBe(3)
    heard()
    expect(stepper.shown).toBe(2)
    stepper.stop()
  })
})

test('pressable says it is off, and does nothing', () => {
  let presses = 0
  pressable(true, () => presses++).onClick()
  expect(presses).toBe(0)
  const on = pressable(false, () => presses++)
  on.onClick()
  expect([presses, on['aria-disabled']]).toEqual([1, undefined])
})

test('roving keeps one Tab stop and moves it with the arrows, Home and End', async () => {
  document.body.innerHTML =
    '<div id="row"><button>a</button><button>b</button><button>c</button></div>'
  const stop = roving(byId('row'))
  const [a, b, c] = document.querySelectorAll('button')
  const stops = (): string => [...document.querySelectorAll('button')].map(x => x.tabIndex).join()
  expect(stops()).toBe('0,-1,-1')
  a?.focus()
  press(a as Element, 'ArrowLeft')
  expect(document.activeElement).toBe(c as Element)
  press(c as Element, 'Home')
  press(a as Element, 'ArrowRight')
  expect(document.activeElement).toBe(b as Element)
  expect(stops()).toBe('-1,0,-1')
  b?.setAttribute('disabled', '')
  await settle()
  expect(a?.tabIndex).toBe(0)
  b?.remove()
  await settle()
  expect(stops()).toBe('0,-1')
  stop()
})

test('makeRoom adds the bars at one edge, and puts back what was there', () => {
  const bar = (tall: number): HTMLElement => {
    const element = document.createElement('div')
    element.getBoundingClientRect = () => new DOMRect(0, 0, 100, tall)
    return element
  }
  const { style } = document.documentElement
  style.scrollPaddingBottom = '4px'
  const one = makeRoom(bar(40), 'bottom')
  const two = makeRoom(bar(20.5), 'bottom')
  expect(style.scrollPaddingBottom).toBe('65px')
  one()
  expect(style.scrollPaddingBottom).toBe('25px')
  two()
  expect(style.scrollPaddingBottom).toBe('4px')
  style.scrollPaddingBottom = ''
})

test('a notice closed from the keyboard gives focus back to what raised it', async () => {
  document.body.innerHTML =
    '<main><button id="delete">Delete</button><st-toaster></st-toaster></main>'
  const toaster = document.querySelector('st-toaster') as StToaster
  byId('delete').focus()
  toaster.post('Deleted Wren', { duration: 0, action: { label: 'Undo', onClick: () => undefined } })
  await settle()
  const undo = toaster.shadowRoot?.querySelector<HTMLElement>('.action')
  undo?.focus()
  undo?.click()
  await settle(120)
  expect(toaster.list()).toEqual([])
  expect(document.activeElement?.id).toBe('delete')
})

test('confirmDialog says what goes and what stays', async () => {
  const answer = confirmDialog({
    heading: 'Delete Wren?',
    gone: 'Deleted: the sheet.',
    kept: 'Kept: the campaign.'
  })
  const element = document.querySelector('st-confirm') as HTMLElement
  await settle()
  expect(element.shadowRoot?.querySelector('[part="gone"]')?.textContent).toContain(
    'Deleted: the sheet.'
  )
  expect(element.shadowRoot?.querySelector('[part="kept"]')?.textContent).toContain(
    'Kept: the campaign.'
  )
  element.remove()
  expect(await answer).toBe(false)
})

test('st-menu: an arrow opens it, a pick closes it with the focus on its button', async () => {
  document.body.innerHTML =
    '<st-menu label="More for Wren"><button id="edit">Edit</button><button id="remove" data-danger>Remove</button></st-menu>'
  const menu = document.querySelector('st-menu') as StMenu
  await menu.updateComplete
  let picked = 0
  byId('remove').addEventListener('click', () => picked++)
  press(menu, 'ArrowUp')
  await settle()
  expect(menu.open).toBe(true)
  expect(document.activeElement?.id).toBe('remove')
  press(byId('remove'), 'ArrowDown')
  expect(document.activeElement?.id).toBe('edit')
  byId('remove').click()
  await menu.updateComplete
  expect([picked, menu.open]).toEqual([1, false])
  expect(menu.shadowRoot?.activeElement?.getAttribute('aria-label')).toBe('More for Wren')
})

describe('st-menu native', () => {
  const open = async () => {
    document.body.innerHTML = `<st-menu native label="Lantern">
      <button slot="trigger" id="trigger">Lit</button>
      <div role="menuitemradio" aria-checked="true" id="lit">Lit</div>
      <div role="menuitemradio" aria-checked="false" id="spent">Spent</div>
      <div role="menuitem" aria-disabled="true" id="refill">Refill</div>
    </st-menu><button id="elsewhere">Elsewhere</button>`
    const menu = document.querySelector('st-menu') as StMenu
    await menu.updateComplete
    const toggles: boolean[] = []
    menu.addEventListener('st-toggle', event =>
      toggles.push((event as CustomEvent<{ open: boolean }>).detail.open)
    )
    return { menu, toggles }
  }
  const lit = (): string | undefined => document.querySelector('[data-highlighted]')?.id

  test('the site’s trigger opens a menu named by the label, placed by the popover', async () => {
    const { menu, toggles } = await open()
    const trigger = byId('trigger')
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    trigger.click()
    await settle()
    expect(menu.open).toBe(true)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(menu.shadowRoot?.activeElement?.getAttribute('role')).toBe('menu')
    expect(menu.shadowRoot?.activeElement?.getAttribute('aria-label')).toBe('Lantern')
    trigger.click()
    await settle()
    expect(menu.open).toBe(false)
    expect(document.activeElement).toBe(trigger)
    expect(toggles).toEqual([true, false])
  })

  test('keys move over radio rows, choose one, and Escape gives the focus back', async () => {
    const { menu, toggles } = await open()
    let picked = ''
    byId('spent').addEventListener('click', () => {
      picked = 'spent'
    })
    press(byId('trigger'), 'ArrowDown')
    await settle()
    expect(lit()).toBe('lit')
    press(byId('lit'), 's')
    expect(lit()).toBe('spent')
    press(byId('spent'), 'Enter')
    await settle()
    expect([picked, menu.open]).toEqual(['spent', false])
    expect(document.activeElement?.id).toBe('trigger')
    press(byId('trigger'), 'ArrowUp')
    await settle()
    expect(lit()).toBe('refill')
    byId('refill').click()
    await settle()
    expect(menu.open).toBe(true)
    press(byId('refill'), 'Escape')
    await settle()
    expect([menu.open, lit(), document.activeElement?.id]).toEqual([false, undefined, 'trigger'])
    expect(toggles).toEqual([true, false, true, false])
  })

  test('a hidden row is skipped, and the key held on a row does not open it again', async () => {
    const { menu } = await open()
    byId('spent').hidden = true
    press(byId('trigger'), 'ArrowDown')
    await settle()
    press(byId('lit'), 'ArrowDown')
    expect(lit()).toBe('refill')
    press(byId('refill'), 'Escape')
    await settle()
    const held = new KeyboardEvent('keydown', {
      key: 'Enter',
      repeat: true,
      cancelable: true,
      bubbles: true
    })
    byId('trigger').dispatchEvent(held)
    await settle()
    expect([held.defaultPrevented, menu.open]).toEqual([true, false])
  })

  test('a click elsewhere closes it, even one that stops there', async () => {
    const { menu } = await open()
    byId('elsewhere').addEventListener('click', event => event.stopPropagation())
    byId('trigger').click()
    await settle()
    byId('elsewhere').click()
    await settle()
    expect(menu.open).toBe(false)
  })
})

test('st-save-bar stays in view only while something is unsaved', async () => {
  document.body.innerHTML = '<st-save-bar state="unsaved"><button>Save</button></st-save-bar>'
  const bar = document.querySelector('st-save-bar') as StSaveBar
  await bar.updateComplete
  const said = (): string | undefined =>
    bar.shadowRoot?.querySelector('[role="status"]')?.textContent ?? undefined
  expect([bar.hasAttribute('stuck'), said()]).toEqual([true, 'Not saved yet'])
  bar.state = 'saved'
  await bar.updateComplete
  expect([bar.hasAttribute('stuck'), said()]).toEqual([false, 'Saved'])
})

test('st-month: a day’s button counts what is in it and says which was pressed', async () => {
  document.body.innerHTML =
    '<st-month month="2026-12" locale="en-US"><a slot="2026-12-25">A</a><a slot="2026-12-25">B</a></st-month>'
  const month = document.querySelector('st-month') as StMonth
  await settle()
  const day = month.shadowRoot?.querySelector<HTMLElement>('[data-date="2026-12-25"] .pick')
  expect(day?.getAttribute('aria-label')).toBe('Friday, December 25, 2 sessions')
  expect(day?.querySelectorAll('i')).toHaveLength(2)
  let date = ''
  month.addEventListener('st-pick', event => {
    date = (event as CustomEvent<{ date: string }>).detail.date
  })
  day?.click()
  expect(date).toBe('2026-12-25')
})

test('st-search offers its starters before anything is typed', async () => {
  document.body.innerHTML = '<st-search starters-label="Looked up often"></st-search>'
  const search = document.querySelector('st-search') as StSearch
  search.starters = [{ id: 'a', label: 'Rest', description: 'What a rest gives back.' }]
  await search.updateComplete
  const input = search.shadowRoot?.querySelector('input') as HTMLInputElement
  const list = search.shadowRoot?.querySelector('[role="listbox"]') as HTMLElement
  expect(list.hidden).toBe(true)
  input.dispatchEvent(new Event('focus'))
  await search.updateComplete
  expect(list.hidden).toBe(false)
  expect(list.querySelector('[part="description"]')?.textContent).toBe('What a rest gives back.')
  input.value = 'x'
  input.dispatchEvent(new Event('input'))
  await search.updateComplete
  expect(list.hidden).toBe(true)
})

test('hold: held at once, late once it has waited too long, then over', async () => {
  const told: (string | undefined)[] = []
  const wait = hold(state => told.push(state), 20)
  await settle(40)
  wait.over()
  wait.over()
  expect(told).toEqual(['held', 'late', undefined])
})
