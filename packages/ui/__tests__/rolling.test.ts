import { afterEach, describe, expect, test } from 'bun:test'
import { rolling } from '../src/rolling'
import type { StRolling } from '../src/rolling'

afterEach(() => {
  document.body.replaceChildren()
})

const plates = (): StRolling[] => [...document.querySelectorAll<StRolling>('st-rolling')]

/** A button on the page, and how often it was pressed. */
function button(): { over: HTMLButtonElement; pressed: () => number } {
  const over = document.createElement('button')
  let count = 0
  over.addEventListener('click', () => {
    count += 1
  })
  document.body.append(over)
  return { over, pressed: () => count }
}

describe('rolling', () => {
  test('says the dice are rolling, then takes it away as they land', async () => {
    const landed = rolling({ duration: 20 })
    const [plate] = plates()
    await plate?.updateComplete
    expect(plate?.shadowRoot?.querySelector('[part="label"]')?.textContent).toBe('Rolling…')
    await landed
    expect(plates()).toEqual([])
  })

  test('rolls made together land together, under one plate', async () => {
    const both = Promise.all([rolling({ duration: 20 }), rolling({ duration: 60_000 })])
    expect(plates()).toHaveLength(1)
    await both
    expect(plates()).toEqual([])
  })

  test('is said to a screen reader once its live region is on the page', async () => {
    const landed = rolling({ duration: 200 })
    const said = () => plates()[0]?.shadowRoot?.querySelector('[role="status"]')?.textContent
    await plates()[0]?.updateComplete
    expect(said()).toBe('')
    await Bun.sleep(130)
    expect(said()).toBe('Rolling…')
    await landed
  })

  test('one caller gone leaves the others waiting', async () => {
    const gone = new AbortController()
    const left = rolling({ duration: 40, signal: gone.signal })
    let landed = false
    const stays = rolling().then(() => {
      landed = true
    })
    gone.abort()
    await left
    expect([landed, plates().length]).toEqual([false, 1])
    await stays
  })

  test('finds the kit’s own button, and what submitted a form', async () => {
    const host = document.createElement('st-button')
    document.body.append(host)
    let presses = 0
    host.addEventListener('click', () => {
      presses += 1
      void rolling({ duration: 40 })
    })
    host.click()
    await Bun.sleep(5)
    host.click()
    expect(presses).toBe(1)
    await Bun.sleep(50)

    const form = document.createElement('form')
    const { over, pressed } = button()
    form.append(over)
    document.body.append(form)
    let landed: Promise<void> | undefined
    form.addEventListener('submit', event => {
      event.preventDefault()
      landed = rolling({ duration: 40 })
    })
    over.click()
    expect(pressed()).toBe(1)
    await Bun.sleep(5)
    over.click()
    expect(pressed()).toBe(1)
    await landed
  })

  test('swallows Enter held on the control, and no other key', async () => {
    const field = document.createElement('input')
    document.body.append(field)
    const heard: string[] = []
    field.addEventListener('keydown', event => heard.push(event.key))
    const landed = rolling({ over: field, duration: 40 })
    await Bun.sleep(5)
    for (const key of ['Enter', ' ', 'd'])
      field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }))
    expect(heard).toEqual([' ', 'd'])
    await landed
  })

  test('a second press of the same control does nothing until they land', async () => {
    const { over, pressed } = button()
    const other = button()
    const landed = rolling({ over, duration: 40 })
    await Bun.sleep(5)
    over.click()
    other.over.click()
    expect([pressed(), other.pressed()]).toEqual([0, 1])
    await landed
    over.click()
    expect(pressed()).toBe(1)
  })

  test('holds each control that joined the wait', async () => {
    const one = button()
    const two = button()
    const landed = Promise.all([one, two].map(({ over }) => rolling({ over, duration: 40 })))
    await Bun.sleep(5)
    one.over.click()
    two.over.click()
    expect([one.pressed(), two.pressed()]).toEqual([0, 0])
    await landed
  })

  test('stands inside the modal that holds the control', async () => {
    const dialog = document.createElement('dialog')
    dialog.setAttribute('open', '')
    const { over } = button()
    dialog.append(over)
    document.body.append(dialog)
    const landed = rolling({ over, duration: 5 })
    expect(plates()[0]?.parentElement).toBe(dialog)
    await landed
    dialog.remove()
    const later = rolling({ over, duration: 5 })
    expect(plates()[0]?.parentElement).toBe(document.body)
    await later
  })

  test('ends at once when whoever waited has gone, and waits for nothing at 0', async () => {
    const gone = new AbortController()
    const landed = rolling({ duration: 60_000, signal: gone.signal })
    gone.abort()
    await landed
    expect(plates()).toEqual([])
    await rolling({ duration: 0 })
    await rolling({ signal: gone.signal })
    expect(plates()).toEqual([])
  })
})
