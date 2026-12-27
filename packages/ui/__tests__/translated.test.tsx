import { afterEach, beforeEach, expect, test } from 'bun:test'
import { act, Fragment, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { survivesTranslation } from '../src/translated'

/** What Chrome's translator does to each text: a <font> before it, then the text goes. */
function translate(root: Node): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) texts.push(walker.currentNode as Text)
  for (const text of texts) {
    if (text.parentElement?.localName === 'font') continue
    const font = document.createElement('font')
    font.textContent = text.data.toUpperCase()
    text.before(font)
    text.remove()
  }
}

const Facts = ({ facts }: { facts: readonly string[] }): ReactNode => (
  <p>
    {facts.map((fact, index) => (
      // Bare text in fragments, as SalvageUnion.io's item cards have it.
      <Fragment key={fact}>
        {index > 0 && ' · '}
        {fact}
      </Fragment>
    ))}
  </p>
)

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

let stop: () => void
let root: Root
let box: HTMLElement
const draw = (page: ReactNode): Promise<void> => act(async () => root.render(page))

beforeEach(() => {
  stop = survivesTranslation()
  box = document.body.appendChild(document.createElement('main'))
  root = createRoot(box)
})
afterEach(async () => {
  await act(async () => root.unmount())
  box.remove()
  stop()
})

test('a translated text that goes takes its translation with it', async () => {
  const page = (note: boolean): ReactNode => (
    <p>
      {note && 'pick one'}
      <b>next</b>
    </p>
  )
  await draw(page(true))
  translate(box)
  await draw(page(false))
  expect(box.textContent).toBe('NEXT')
})

test('something new goes in before a translated text, not at the end', async () => {
  const page = (mark: boolean): ReactNode => <p>{mark && <i>!</i>}pick one</p>
  await draw(page(false))
  translate(box)
  await draw(page(true))
  expect(box.textContent).toBe('!PICK ONE')
})

test('a changed text shows its new words', async () => {
  const page = (hp: number): ReactNode => (
    <p>
      {hp}
      {' of 10'}
    </p>
  )
  await draw(page(4))
  translate(box)
  await draw(page(3))
  expect(box.textContent).toBe('3 OF 10')
})

test('a list of translated facts can lose, gain and reorder them', async () => {
  await draw(<Facts facts={['range', 'damage', 'turn']} />)
  translate(box)
  await draw(<Facts facts={['turn', 'heat', 'range']} />)
  expect(box.textContent?.toLowerCase()).toBe('turn · heat · range')
})

test('a translator can show the original again', async () => {
  const page = (note: boolean): ReactNode => <p>{note && 'pick one'}</p>
  await draw(page(true))
  const text = box.querySelector('p')?.firstChild as Text
  translate(box)
  await Promise.resolve()
  const font = box.querySelector('font') as HTMLElement
  const line = font.parentNode as Node
  line.insertBefore(text, font)
  line.removeChild(font)
  expect(box.innerHTML).toBe('<p>pick one</p>')
  await draw(page(false))
  expect(box.textContent).toBe('')
})

test('a wrong parent that is no translation still throws', () => {
  const stray = document.createElement('i')
  expect(() => box.removeChild(stray)).toThrow()
  expect(() => box.insertBefore(document.createElement('b'), stray)).toThrow()
})
