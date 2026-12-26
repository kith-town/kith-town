import { afterEach, describe, expect, test } from 'bun:test'
import { act, cleanup, render } from '@testing-library/react'
import type { LitElement } from 'lit'
import { createRef } from 'react'
import { renderToString } from 'react-dom/server'
import '../src/box'
import { wrap } from '../src/internal/react'
import { Footer } from '../src/react/footer'
import { Search } from '../src/react/search'
import { Segmented } from '../src/react/segmented'
import { Switch } from '../src/react/switch'

afterEach(cleanup)

const Box = wrap<{ label?: string; tone?: string; pad?: number; flush?: boolean }>('st-box')

describe('React wrappers', () => {
  test('primitives become attributes, so server rendering writes them', () => {
    const html = renderToString(
      <Box label="Gear" tone="sunken" pad={2} flush className="gear">
        Body
      </Box>
    )
    expect(html).toContain('<st-box')
    expect(html).toContain('label="Gear"')
    expect(html).toContain('tone="sunken"')
    expect(html).toContain('pad="2"')
    expect(html).toMatch(/flush(=""|\s|>)/)
    expect(html).toContain('class="gear"')
    expect(html).toContain('Body')
  })

  test('arrays and objects are set as properties', async () => {
    const options = [{ value: 'day', label: 'Day' }]
    const { container } = render(<Segmented options={options} />)
    const element = container.querySelector('st-segmented') as LitElement & { options: unknown }
    expect(element.options).toBe(options)
    await element.updateComplete
    expect(element.shadowRoot?.querySelector('button, [role="radio"]')?.textContent).toContain(
      'Day'
    )
  })

  test('handlers listen for the element’s events', async () => {
    const queries: string[] = []
    const { container } = render(<Search onStSearch={event => queries.push(event.detail.query)} />)
    const element = container.querySelector('st-search') as LitElement
    await element.updateComplete
    const input = element.shadowRoot?.querySelector('input') as HTMLInputElement
    input.value = 'tinker'
    act(() => {
      input.dispatchEvent(new Event('input'))
    })
    expect(queries).toEqual(['tinker'])
  })

  test('a boolean turned off clears the attribute it set', async () => {
    const { container, rerender } = render(<Switch checked>Dark</Switch>)
    const element = container.querySelector('st-switch') as LitElement & { checked: boolean }
    expect(element.checked).toBe(true)
    rerender(<Switch checked={false}>Dark</Switch>)
    expect(element.checked).toBe(false)
    rerender(<Switch checked>Dark</Switch>)
    expect(element.checked).toBe(true)
  })

  test('a parent re-render does not undo what the element changed itself', async () => {
    const { container, rerender } = render(<Switch checked={false}>Dark</Switch>)
    const element = container.querySelector('st-switch') as LitElement & { checked: boolean }
    await element.updateComplete
    act(() => {
      element.shadowRoot?.querySelector<HTMLElement>('[role="switch"]')?.click()
    })
    expect(element.checked).toBe(true)
    rerender(<Switch checked={false}>Dark</Switch>)
    expect(element.checked).toBe(true)
  })

  test('an object prop the caller stops passing is cleared', async () => {
    const options = [{ value: 'day', label: 'Day' }]
    const { container, rerender } = render(<Segmented options={options} />)
    const element = container.querySelector('st-segmented') as LitElement & { options: unknown }
    expect(element.options).toBe(options)
    rerender(<Segmented />)
    expect(element.options).toBeUndefined()
    await element.updateComplete
    expect(element.shadowRoot?.querySelector('button, [role="radio"]')).toBeNull()
  })

  test('a ref gets the element, for its methods', () => {
    const ref = createRef<HTMLElement>()
    const { container } = render(<Box ref={ref}>Body</Box>)
    expect(ref.current).toBe(container.querySelector('st-box'))
  })

  test('children with a slot reach the element’s named slots', () => {
    const { container } = render(
      <Footer>
        <a href="/about/">About</a>
        <span slot="stamps">Rolls</span>
      </Footer>
    )
    expect(container.querySelector('st-footer [slot="stamps"]')?.textContent).toBe('Rolls')
  })
})
