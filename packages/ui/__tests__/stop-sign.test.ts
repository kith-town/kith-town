import { afterEach, describe, expect, test } from 'bun:test'
import type { LitElement } from 'lit'
import type { StConfirm } from '../src/confirm'
import '../src/stop-notice'
import type { StStopNotice } from '../src/stop-notice'
import type { StStopEvent, StStopSign } from '../src/stop-sign'
import '../src/stop-sign'

afterEach(() => {
  document.body.innerHTML = ''
})

async function mount<T extends LitElement>(tag: string, props: Partial<T> = {}): Promise<T> {
  const element = Object.assign(document.createElement(tag), props) as T
  document.body.append(element)
  await element.updateComplete
  return element
}
const words = (element: LitElement): string =>
  (element.shadowRoot?.textContent ?? '').replace(/\s+/g, ' ')
const question = (sign: StStopSign): StConfirm =>
  sign.shadowRoot?.querySelector('st-confirm') as StConfirm
function heard(sign: StStopSign): (string | null)[] {
  const ids: (string | null)[] = []
  sign.addEventListener('st-stop', event => ids.push((event as StStopEvent).detail.id))
  return ids
}

describe('st-stop-sign', () => {
  test('asks before it sends, and sends once', async () => {
    const sign = await mount<StStopSign>('st-stop-sign', { game: 'Umbra' })
    const ids = heard(sign)
    sign.shadowRoot?.querySelector('button')?.click()
    await sign.updateComplete
    expect(question(sign).open).toBe(true)
    expect(ids).toEqual([])
    question(sign).dispatchEvent(new CustomEvent('st-confirm'))
    question(sign).dispatchEvent(new CustomEvent('st-cancel'))
    expect(ids).toEqual([null])
  })

  test('says the GM is told who, by the game’s own word, and not to the GM', async () => {
    const sign = await mount<StStopSign>('st-stop-sign', { game: 'Umbra', runner: 'Mediator' })
    expect(words(sign)).toContain('This pauses Umbra')
    expect(words(sign)).toContain('except your Mediator.')
    sign.runs = true
    await sign.updateComplete
    expect(words(sign)).not.toContain('Mediator')
  })

  test('asks somebody who isn’t on the roster whether they are at the table, and still sends', async () => {
    const sign = await mount<StStopSign>('st-stop-sign', { game: 'Umbra', visitor: true })
    const ids = heard(sign)
    expect(words(sign)).toContain('You’re not on Umbra’s roster.')
    expect(words(sign)).toContain('If you’re at this table now, send it.')
    expect(question(sign).confirmLabel).toBe('Yes, send it')
    question(sign).dispatchEvent(new CustomEvent('st-confirm'))
    expect(ids).toEqual([null])
  })

  test('is the X Card where the site calls it that, and credits it either way', async () => {
    const sign = await mount<StStopSign>('st-stop-sign')
    expect(sign.shadowRoot?.querySelector('button')?.getAttribute('aria-label')).toBe('Stop sign')
    expect(words(sign)).toContain('X-Card by John Stavropoulos')
    sign.xCard = true
    await sign.updateComplete
    expect(sign.shadowRoot?.querySelector('button')?.getAttribute('aria-label')).toBe('X Card')
    expect(question(sign).heading).toBe('Press the X Card?')
    expect(words(sign)).toContain('X-Card by John Stavropoulos')
  })

  test('asks which campaign, and never sends one that has left the list', async () => {
    const games = [
      { id: 'a', name: 'Umbra' },
      { id: 'b', name: 'Crown' }
    ]
    const sign = await mount<StStopSign>('st-stop-sign', { games })
    const ids = heard(sign)
    const [, second] = sign.shadowRoot?.querySelectorAll('input') ?? []
    second?.dispatchEvent(new Event('change'))
    question(sign).dispatchEvent(new CustomEvent('st-confirm'))
    sign.games = games.slice(0, 1)
    await sign.updateComplete
    question(sign).dispatchEvent(new CustomEvent('st-confirm'))
    expect(ids).toEqual(['b', 'a'])
  })

  test('says what to do instead when it can’t be sent, and sends nothing', async () => {
    const sign = await mount<StStopSign>('st-stop-sign', { unavailable: 'Say it out loud.' })
    const ids = heard(sign)
    expect(words(sign)).toContain('Say it out loud.')
    question(sign).dispatchEvent(new CustomEvent('st-confirm'))
    expect(ids).toEqual([])
  })
})

describe('st-stop-notice', () => {
  test('keeps the name back until the GM asks, and again when it changes', async () => {
    const notice = await mount<StStopNotice>('st-stop-notice', { by: 'Wren' })
    expect(words(notice)).not.toContain('Wren')
    notice.shadowRoot?.querySelector<HTMLElement>('st-button')?.click()
    await notice.updateComplete
    expect(words(notice)).toContain('Wren pressed it. Only you can see this')
    notice.by = 'Wren and Ada'
    await notice.updateComplete
    expect(words(notice)).not.toContain('Ada')
  })

  test('is the X Card’s where the site calls it that', async () => {
    const notice = await mount<StStopNotice>('st-stop-notice', { game: 'Umbra', xCard: true })
    expect(words(notice)).toContain('X Card: Umbra')
    expect(words(notice)).not.toContain('Stop sign')
  })

  test('offers Resume play only to who may take it down', async () => {
    const notice = await mount<StStopNotice>('st-stop-notice')
    expect(words(notice)).not.toContain('Resume play')
    notice.mayLift = true
    await notice.updateComplete
    let resumed = 0
    notice.addEventListener('st-resume', () => resumed++)
    notice.shadowRoot?.querySelector<HTMLElement>('st-button')?.click()
    expect(resumed).toBe(1)
  })
})
