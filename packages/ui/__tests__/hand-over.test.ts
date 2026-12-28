import { afterEach, expect, test } from 'bun:test'
import type { StDialog } from '../src/dialog'
import type { StSelect } from '../src/select'
import type { HandOverPlayer, StHandOver } from '../src/kith/hand-over'
import '../src/kith/hand-over'

afterEach(() => {
  document.body.replaceChildren()
})

const MIRA = { accountId: 'a1', name: 'Mira' }
const TOMAS = { accountId: 'a2', name: 'Tomas' }

async function mount(players: readonly HandOverPlayer[], more: Partial<StHandOver> = {}) {
  const element = document.createElement('st-hand-over') as StHandOver
  Object.assign(element, { players, open: true, ...more })
  const heard: unknown[] = []
  element.addEventListener('st-hand-over', event => heard.push((event as CustomEvent).detail))
  element.addEventListener('st-cancel', () => heard.push('cancel'))
  document.body.append(element)
  await element.updateComplete
  return { element, heard }
}
const part = <T extends HTMLElement>(element: StHandOver, name: string): T => {
  const found = element.shadowRoot?.querySelector<T>(`[part="${name}"]`)
  if (!found) throw new Error(`no ${name}`)
  return found
}
const pick = async (element: StHandOver, accountId: string) => {
  const select = part<StSelect>(element, 'player')
  select.value = accountId
  select.dispatchEvent(new Event('change'))
  await element.updateComplete
}

test('hands it to whoever was picked, and stays open until the site closes it', async () => {
  const { element, heard } = await mount([MIRA, TOMAS])
  await pick(element, 'a2')
  part(element, 'confirm').click()
  expect(heard).toEqual([TOMAS])
  expect(element.open).toBe(true)
})

test('with nobody to take it, says so and can only be closed', async () => {
  const { element, heard } = await mount([])
  expect(part(element, 'player').textContent).toContain('Invite a player first')
  part(element, 'confirm').click()
  part(element, 'cancel').click()
  expect(heard).toEqual(['cancel'])
  expect(element.open).toBe(false)
})

test('somebody who leaves while picked is never swapped for another player', async () => {
  const { element, heard } = await mount([MIRA, TOMAS])
  element.players = [TOMAS]
  await element.updateComplete
  part(element, 'confirm').click()
  expect(heard).toEqual([])
  await pick(element, 'a2')
  part(element, 'confirm').click()
  expect(heard).toEqual([TOMAS])
})

test('while it is handed over, it can be neither pressed again nor closed', async () => {
  const { element, heard } = await mount([MIRA], { busy: true })
  part(element, 'confirm').click()
  part(element, 'cancel').click()
  element.shadowRoot?.querySelector<StDialog>('st-dialog')?.close('escape')
  await element.updateComplete
  expect(heard).toEqual([])
  expect(element.open).toBe(true)
})
